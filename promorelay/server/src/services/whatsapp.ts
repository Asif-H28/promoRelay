import { env } from '../config/env.js';
import { parseTemplate, type MetaTemplate, type TemplateInfo } from '../lib/template.js';

/* ---------- Errors ---------- */

export class MetaApiError extends Error {
  readonly status: number;
  readonly code?: number;
  readonly subcode?: number;
  readonly details?: string;

  constructor(opts: { message: string; status: number; code?: number; subcode?: number; details?: string }) {
    super(opts.message);
    this.name = 'MetaApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.subcode = opts.subcode;
    this.details = opts.details;
  }
}

export class MetaNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MetaNetworkError';
  }
}

/** Plain-language advice for the Meta error codes you're most likely to see. */
const ERROR_HINTS: Record<number, string> = {
  0: 'Meta could not authenticate the access token. Generate a new System User token.',
  3: 'This app is missing the WhatsApp capability or permission.',
  10: 'The token lacks permission. Give the system user access to the WhatsApp account with whatsapp_business_messaging and whatsapp_business_management.',
  190: 'The access token expired or is invalid. Generate a permanent System User token and update META_ACCESS_TOKEN.',
  368: 'The number is temporarily blocked for policy violations. Check WhatsApp Manager.',
  130429: 'Throughput limit hit. Sending will retry more slowly.',
  131008: 'A required template variable is missing.',
  131009: 'One of the values is not valid (check the phone number and the header media).',
  131021: "You can't message the business number itself.",
  131026: "Undeliverable: the number may not be on WhatsApp, or the person hasn't accepted WhatsApp's latest terms.",
  131030: "This number isn't on the test number's allowed list. Add it under developers.facebook.com → your app → WhatsApp → API Setup → To → Manage phone number list (5 numbers max), or send from your real business number.",
  131031: 'The WhatsApp Business Account is locked. Check WhatsApp Manager for the reason.',
  131042: 'Payment problem on the WhatsApp Business Account. Check the payment method in WhatsApp Manager.',
  131045: 'The phone number is not registered with the Cloud API.',
  131048: 'Meta limited this number for spam-like activity. Review list quality before sending more.',
  131049: 'Meta held this marketing message back because the person already received many marketing messages recently. Try them again in a few days, not straight away.',
  131050: 'This person stopped marketing messages from your business. They were added to your opt-out list.',
  131053: 'Meta could not use the header media. Upload the image again or check the link.',
  131056: 'Too many messages to this number in a short time. Retrying later.',
  132000: 'The number of variables sent does not match the template.',
  132001: 'Template not found in this language. Check it is approved and the language matches.',
  132005: 'The message is too long after filling in the variables.',
  132007: 'The filled-in text breaks WhatsApp formatting or content rules.',
  132012: 'A variable value is in the wrong format for this template.',
  132015: 'Meta paused this template because of low quality. Wait for it to resume or edit it.',
  132016: 'Meta disabled this template because of low quality.',
  133010: 'The phone number is not registered with the Cloud API. Register it first.',
};

export function errorHint(code?: number): string | undefined {
  return code === undefined ? undefined : ERROR_HINTS[code];
}

export function describeMetaError(err: MetaApiError | MetaNetworkError): string {
  if (err instanceof MetaNetworkError) return err.message;
  const hint = errorHint(err.code);
  const base = err.code ? `${err.message} (code ${err.code})` : err.message;
  return hint ? `${base}. ${hint}` : base;
}

// Errors that will hit every message in the campaign: stop instead of failing the whole list one by one.
const CAMPAIGN_STOP_CODES = new Set([
  0, 3, 10, 190, 368, 131005, 131008, 131031, 131042, 131045, 131048, 131053, 131057, 132000, 132001, 132012,
  132015, 132016, 133010,
]);
// Temporary problems worth retrying.
const RETRY_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 133004]);

export interface ErrorClass {
  kind: 'retry' | 'campaign' | 'recipient';
  code?: number;
  title: string;
  details?: string;
  retryAfterMs: number;
}

export function classifyError(err: unknown): ErrorClass {
  if (err instanceof MetaNetworkError) return { kind: 'retry', title: err.message, retryAfterMs: 10_000 };
  if (err instanceof MetaApiError) {
    const { code } = err;
    const base = { code, title: err.message, details: err.details };
    if (code !== undefined) {
      if (CAMPAIGN_STOP_CODES.has(code) || (code >= 200 && code <= 299))
        return { ...base, kind: 'campaign', retryAfterMs: 0 };
      if (RETRY_CODES.has(code)) {
        const wait = code === 131056 ? 60_000 : [4, 80007, 130429].includes(code) ? 30_000 : 10_000;
        return { ...base, kind: 'retry', retryAfterMs: wait };
      }
    }
    if (err.status >= 500 || err.status === 429) return { ...base, kind: 'retry', retryAfterMs: 15_000 };
    return { ...base, kind: 'recipient', retryAfterMs: 0 };
  }
  return { kind: 'retry', title: err instanceof Error ? err.message : String(err), retryAfterMs: 10_000 };
}

/* ---------- HTTP ---------- */

interface RequestOptions {
  method?: 'GET' | 'POST';
  json?: unknown;
  form?: FormData;
  timeoutMs?: number;
}

function graphUrl(pathOrUrl: string): string {
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  return `${env.meta.apiBaseUrl}/${env.meta.graphVersion}/${pathOrUrl.replace(/^\/+/, '')}`;
}

async function graphRequest<T>(pathOrUrl: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${env.meta.accessToken}` };
  let body: string | FormData | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form;
  }

  let res: Response;
  try {
    res = await fetch(graphUrl(pathOrUrl), {
      method: opts.method ?? 'GET',
      headers,
      body,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    throw new MetaNetworkError(
      timedOut ? 'The request to Meta timed out' : `Could not reach Meta: ${err instanceof Error ? err.message : err}`,
    );
  }

  const text = await res.text();
  let data: any = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!res.ok || data?.error) {
    const e = data?.error ?? {};
    throw new MetaApiError({
      message: e.message ?? `Meta returned HTTP ${res.status}`,
      status: res.status,
      code: typeof e.code === 'number' ? e.code : undefined,
      subcode: typeof e.error_subcode === 'number' ? e.error_subcode : undefined,
      details: e.error_data?.details,
    });
  }
  return data as T;
}

/* ---------- Templates ---------- */

let templateCache: { at: number; templates: TemplateInfo[] } | null = null;
const TEMPLATE_CACHE_MS = 60_000;

export function invalidateTemplateCache(): void {
  templateCache = null;
}

export async function getTemplates(forceRefresh = false): Promise<TemplateInfo[]> {
  if (!forceRefresh && templateCache && Date.now() - templateCache.at < TEMPLATE_CACHE_MS) return templateCache.templates;

  const raw: MetaTemplate[] = [];
  let next: string | undefined = `${env.meta.wabaId}/message_templates?limit=100`;
  for (let page = 0; next && page < 20; page++) {
    const res: { data?: MetaTemplate[]; paging?: { next?: string } } = await graphRequest(next);
    raw.push(...(res.data ?? []));
    next = res.paging?.next;
  }

  const templates = raw
    .map(parseTemplate)
    .sort((a, b) => Number(b.sendable) - Number(a.sendable) || a.name.localeCompare(b.name));
  templateCache = { at: Date.now(), templates };
  return templates;
}

/* ---------- Phone number ---------- */

export interface PhoneNumberInfo {
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
}

export function getPhoneNumberInfo(): Promise<PhoneNumberInfo> {
  return graphRequest(`${env.meta.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`);
}

/* ---------- Media & messages ---------- */

/** Uploads header media once; the returned id can be reused for 30 days. */
export async function uploadMedia(buffer: Buffer, mimeType: string, fileName: string): Promise<string> {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);
  const res = await graphRequest<{ id: string }>(`${env.meta.phoneNumberId}/media`, {
    method: 'POST',
    form,
    timeoutMs: 60_000,
  });
  return res.id;
}

export interface SendResult {
  messages?: Array<{ id: string; message_status?: string }>;
}

export function sendTemplateMessage(
  to: string,
  template: { name: string; language: string },
  components: Record<string, unknown>[],
): Promise<SendResult> {
  return graphRequest<SendResult>(`${env.meta.phoneNumberId}/messages`, {
    method: 'POST',
    json: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        ...(components.length ? { components } : {}),
      },
    },
  });
}
