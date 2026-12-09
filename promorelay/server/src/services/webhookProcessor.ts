import { createHmac, timingSafeEqual } from 'node:crypto';
import { Campaign } from '../models/Campaign.js';
import { InboundMessage } from '../models/InboundMessage.js';
import { WebhookEvent, type MetaStatusError } from '../models/WebhookLog.js';
import { markOptedIn, markOptedOut, rememberContact } from './contacts.js';
import { orgsForWabaIds, type Org } from './orgs.js';
import { applyStatus, parkStatus } from './statusUpdater.js';
import { invalidateTemplateCache } from './whatsapp.js';

/** Checks Meta's X-Hub-Signature-256 header against the raw request body, using one Meta app's secret. */
export function signatureMatches(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header) return false;
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

const OPT_OUT_WORDS = new Set(['STOP', 'STOP ALL', 'STOP PROMOTIONS', 'STOP MESSAGES', 'UNSUBSCRIBE', 'OPT OUT', 'OPTOUT']);
const OPT_IN_WORDS = new Set(['START', 'SUBSCRIBE', 'OPT IN', 'OPTIN', 'UNSTOP']);

export function detectIntent(text: string): 'opt_out' | 'opt_in' | undefined {
  const normalized = text
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (OPT_OUT_WORDS.has(normalized)) return 'opt_out';
  if (OPT_IN_WORDS.has(normalized)) return 'opt_in';
  return undefined;
}

/* Only the parts of Meta's payload we read. */
interface WaStatus {
  id: string;
  status: string;
  timestamp: string;
  errors?: MetaStatusError[];
}

interface WaContact {
  wa_id?: string;
  user_id?: string;
  profile?: { name?: string };
}

interface WaMessage {
  id: string;
  from?: string;
  from_user_id?: string;
  timestamp: string;
  type: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string; filename?: string };
  reaction?: { emoji?: string };
}

function messageText(m: WaMessage): string {
  switch (m.type) {
    case 'text':
      return m.text?.body ?? '';
    case 'button': // tap on a template quick-reply button, e.g. "Stop promotions"
      return m.button?.text ?? m.button?.payload ?? '';
    case 'interactive':
      return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
    case 'image':
    case 'video':
      return m[m.type]?.caption || `[${m.type}]`;
    case 'document':
      return m.document?.caption || `[document${m.document?.filename ? `: ${m.document.filename}` : ''}]`;
    case 'reaction':
      return `Reacted ${m.reaction?.emoji ?? ''}`.trim();
    default:
      return `[${m.type}]`;
  }
}

function toDate(unixSeconds: string | undefined): Date {
  const n = Number(unixSeconds);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
}

async function handleStatus(org: Org, s: WaStatus): Promise<void> {
  if (typeof s?.id !== 'string' || !s.id) return;
  if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) return;
  const event = {
    orgId: org.id,
    wamid: s.id,
    status: s.status as 'sent' | 'delivered' | 'read' | 'failed',
    timestamp: toDate(s.timestamp),
    errors: s.errors,
  };
  const result = await applyStatus(event);
  if (result === 'unknown') await parkStatus(event);
}

async function handleInbound(org: Org, m: WaMessage, contacts: WaContact[]): Promise<void> {
  if (typeof m?.id !== 'string' || !m.id) return;
  const contact = contacts.find((c) => c.wa_id && c.wa_id === m.from) ?? contacts[0];
  const who = {
    phone: m.from ?? contact?.wa_id,
    bsuid: contact?.user_id ?? m.from_user_id,
    name: contact?.profile?.name,
  };
  const text = messageText(m);
  const action = detectIntent(text);

  try {
    await InboundMessage.create({
      orgId: org.id,
      wamid: m.id,
      from: who.phone,
      bsuid: who.bsuid,
      name: who.name,
      type: m.type,
      text,
      action,
      receivedAt: toDate(m.timestamp),
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return; // Meta re-sent a webhook we already handled
    throw err;
  }

  if (action === 'opt_out') await markOptedOut(org.id, who, 'reply');
  else if (action === 'opt_in') await markOptedIn(org.id, who);
  else await rememberContact(org.id, who);
}

async function handleTemplateStatus(org: Org, value: Record<string, unknown>): Promise<void> {
  invalidateTemplateCache(org.wabaId);
  const event = String(value.event ?? '');
  const name = value.message_template_name as string | undefined;
  if (!name || !['PAUSED', 'DISABLED', 'REJECTED', 'PENDING_DELETION'].includes(event)) return;
  const language = value.message_template_language as string | undefined;
  const reason = value.reason && value.reason !== 'NONE' ? ` (${value.reason})` : '';
  await Campaign.updateMany(
    { orgId: org.id, status: 'SENDING', 'template.name': name, ...(language ? { 'template.language': language } : {}) },
    { $set: { status: 'PAUSED', pauseReason: `Meta changed this template's status to ${event}${reason}.` } },
  );
}

/** Processes one webhook delivery for organizations whose signature checked out. Safe to run twice. */
async function processWebhook(payload: any, orgs: Org[]): Promise<void> {
  const byWaba = new Map(orgs.map((o) => [o.wabaId, o]));
  const entries: any[] = Array.isArray(payload?.entry) ? payload.entry : [];
  const firstOrg = entries.map((e) => byWaba.get(String(e?.id))).find(Boolean);
  await WebhookEvent.create({ orgId: firstOrg?.id, payload }).catch((err) => console.error('[webhook] could not log event', err));
  if (payload?.object !== 'whatsapp_business_account') return;

  for (const entry of entries) {
    // Each WhatsApp account's events are only trusted if its own Meta app signed them.
    const org = byWaba.get(String(entry?.id));
    if (!org) continue;
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      if (change.field === 'messages') {
        for (const status of (value.statuses ?? []) as WaStatus[]) await handleStatus(org, status);
        const contacts = (value.contacts ?? []) as WaContact[];
        for (const message of (value.messages ?? []) as WaMessage[]) await handleInbound(org, message, contacts);
      } else if (change.field === 'message_template_status_update') {
        await handleTemplateStatus(org, value);
      }
    }
  }
}

export type WebhookOutcome = 'processed' | 'unauthorized' | 'invalid';

/**
 * Every organization's Meta app posts to the same address. The WhatsApp account id in the
 * payload says which organization it's for; that organization's app secret must match the signature.
 */
export async function receiveWebhook(raw: Buffer, signature: string | undefined): Promise<WebhookOutcome> {
  let payload: any;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    payload = undefined;
  }
  const entries: any[] = Array.isArray(payload?.entry) ? payload.entry : [];
  const wabaIds = [...new Set(entries.map((e) => String(e?.id ?? '')).filter(Boolean))];

  let candidates = wabaIds.length ? await orgsForWabaIds(wabaIds) : [];
  // Unknown account (e.g. Meta's dashboard test events): accept it if any of our apps signed it.
  if (!candidates.length) candidates = await orgsForWabaIds([]);
  const verified = candidates.filter((o) => o.appSecret && signatureMatches(raw, signature, o.appSecret));
  if (!verified.length) return 'unauthorized';
  if (payload === undefined) return 'invalid';

  await processWebhook(payload, verified);
  return 'processed';
}
