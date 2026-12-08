import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { Campaign } from '../models/Campaign.js';
import { InboundMessage } from '../models/InboundMessage.js';
import { WebhookEvent, type MetaStatusError } from '../models/WebhookLog.js';
import { markOptedIn, markOptedOut, rememberContact } from './contacts.js';
import { applyStatus, parkStatus } from './statusUpdater.js';
import { invalidateTemplateCache } from './whatsapp.js';

/** Checks Meta's X-Hub-Signature-256 header against the raw request body. */
export function verifySignature(rawBody: Buffer, header: string | undefined): boolean {
  if (!header) return false;
  const expected = `sha256=${createHmac('sha256', env.meta.appSecret).update(rawBody).digest('hex')}`;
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

async function handleStatus(s: WaStatus): Promise<void> {
  if (typeof s?.id !== 'string' || !s.id) return;
  if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) return;
  const event = {
    wamid: s.id,
    status: s.status as 'sent' | 'delivered' | 'read' | 'failed',
    timestamp: toDate(s.timestamp),
    errors: s.errors,
  };
  const result = await applyStatus(event);
  if (result === 'unknown') await parkStatus(event);
}

async function handleInbound(m: WaMessage, contacts: WaContact[]): Promise<void> {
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

  if (action === 'opt_out') await markOptedOut(who, 'reply');
  else if (action === 'opt_in') await markOptedIn(who);
  else await rememberContact(who);
}

async function handleTemplateStatus(value: Record<string, unknown>): Promise<void> {
  invalidateTemplateCache();
  const event = String(value.event ?? '');
  const name = value.message_template_name as string | undefined;
  if (!name || !['PAUSED', 'DISABLED', 'REJECTED', 'PENDING_DELETION'].includes(event)) return;
  const language = value.message_template_language as string | undefined;
  const reason = value.reason && value.reason !== 'NONE' ? ` (${value.reason})` : '';
  await Campaign.updateMany(
    { status: 'SENDING', 'template.name': name, ...(language ? { 'template.language': language } : {}) },
    { $set: { status: 'PAUSED', pauseReason: `Meta changed this template's status to ${event}${reason}.` } },
  );
}

/** Processes one webhook delivery. Safe to run twice for the same payload. */
export async function processWebhook(payload: any): Promise<void> {
  await WebhookEvent.create({ payload }).catch((err) => console.error('[webhook] could not log event', err));
  if (payload?.object !== 'whatsapp_business_account') return;

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      if (change.field === 'messages') {
        for (const status of (value.statuses ?? []) as WaStatus[]) await handleStatus(status);
        const contacts = (value.contacts ?? []) as WaContact[];
        for (const message of (value.messages ?? []) as WaMessage[]) await handleInbound(message, contacts);
      } else if (change.field === 'message_template_status_update') {
        await handleTemplateStatus(value);
      }
    }
  }
}
