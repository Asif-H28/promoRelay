import { Router } from 'express';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { badRequest, notFound } from '../lib/errors.js';
import { Campaign } from '../models/Campaign.js';
import { Contact } from '../models/Contact.js';
import { InboundMessage } from '../models/InboundMessage.js';
import { Organization, type OrganizationDoc } from '../models/Organization.js';
import {
  checkConnection,
  encryptCredentials,
  forgetOrg,
  linkApp,
  publicOrg,
  rememberDisplay,
  uniqueSlug,
  type Credentials,
} from '../services/orgs.js';
import { wakeDispatcher } from '../services/dispatcher.js';
import { invalidateTemplateCache } from '../services/whatsapp.js';
import { forgetAccountStatus } from './overview.js';
import { orgOf, webhookInfo } from './orgScope.js';

/* ---------- Input ---------- */

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function metaId(value: unknown, label: string, example: string): string {
  const id = text(value);
  if (!id) throw badRequest(`Enter the ${label}.`);
  if (!/^\d{5,30}$/.test(id))
    throw badRequest(`The ${label} is a long number like ${example}, shown in the Meta app (Use cases → Customize → Step 1).`);
  return id;
}

function dailyCap(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 1_000_000) throw badRequest('The daily limit must be a whole number of people, like 250.');
  return n;
}

function contactEmail(value: unknown): string {
  const email = text(value);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('That contact email doesn\'t look right.');
  return email;
}

function credentialsFrom(body: Record<string, unknown>): Credentials {
  const creds = {
    wabaId: metaId(body.wabaId, 'WhatsApp Business Account ID', '102938475610293'),
    phoneNumberId: metaId(body.phoneNumberId, 'phone number ID', '109283746501928'),
    accessToken: text(body.accessToken),
    appSecret: text(body.appSecret),
  };
  if (!creds.accessToken) throw badRequest('Paste the permanent access token (System User token).');
  if (!creds.appSecret) throw badRequest("Paste the Meta app's app secret (App settings → Basic).");
  return creds;
}

async function assertWabaFree(wabaId: string, exceptId?: Types.ObjectId): Promise<void> {
  const filter: Record<string, unknown> = { wabaId };
  if (exceptId) filter._id = { $ne: exceptId };
  const other = await Organization.findOne(filter).select('name').lean();
  if (other) throw badRequest(`"${other.name}" already uses this WhatsApp Business Account.`);
}

/* ---------- /api/orgs ---------- */

export const orgsRouter = Router();

orgsRouter.get('/', async (_req, res) => {
  const [docs, active] = await Promise.all([
    Organization.find().sort({ name: 1 }).lean(),
    Campaign.aggregate<{ _id: unknown; sending: number; paused: number }>([
      { $match: { status: { $in: ['SENDING', 'PAUSED'] } } },
      {
        $group: {
          _id: '$orgId',
          sending: { $sum: { $cond: [{ $eq: ['$status', 'SENDING'] }, 1, 0] } },
          paused: { $sum: { $cond: [{ $eq: ['$status', 'PAUSED'] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const byOrg = new Map(active.map((a) => [String(a._id), a]));
  res.json({
    organizations: docs.map((d) => ({
      ...publicOrg(d),
      sendingCampaigns: byOrg.get(String(d._id))?.sending ?? 0,
      pausedCampaigns: byOrg.get(String(d._id))?.paused ?? 0,
    })),
  });
});

/** Checks credentials with Meta before they're saved. */
orgsRouter.post('/check', async (req, res) => {
  res.json(await checkConnection(credentialsFrom(req.body ?? {})));
});

orgsRouter.post('/', async (req, res) => {
  const body = req.body ?? {};
  const name = text(body.name);
  if (!name) throw badRequest('Give the organization a name.');
  if (name.length > 80) throw badRequest('Keep the name under 80 characters.');
  const creds = credentialsFrom(body);
  await assertWabaFree(creds.wabaId);

  const check = await checkConnection(creds);
  const created = await Organization.create({
    name,
    slug: await uniqueSlug(name),
    wabaId: creds.wabaId,
    phoneNumberId: creds.phoneNumberId,
    ...encryptCredentials(creds),
    dailyCap: body.dailyCap === undefined || body.dailyCap === '' ? env.dailyRecipientCap : dailyCap(body.dailyCap),
    businessName: text(body.businessName) || undefined,
    contactEmail: contactEmail(body.contactEmail) || undefined,
  });
  await rememberDisplay(created._id, check.phone);
  const linkError = await linkApp(created._id, { ...creds });

  const doc = (await Organization.findById(created._id).lean())!;
  res.status(201).json({ organization: publicOrg(doc), check, linkError, webhook: webhookInfo(req) });
});

/* ---------- /api/orgs/:orgId/... (after loadOrg) ---------- */

export const orgSettingsRouter = Router();

async function currentDoc(orgId: unknown): Promise<OrganizationDoc> {
  const doc = await Organization.findById(orgId).lean();
  if (!doc) throw notFound('Organization not found');
  return doc;
}

orgSettingsRouter.get('/settings', async (req, res) => {
  const doc = await currentDoc(orgOf(res).id);
  const webhook = webhookInfo(req);
  res.json({ organization: publicOrg(doc), webhook, privacyUrl: `${webhook.origin}/privacy/${doc.slug}` });
});

orgSettingsRouter.patch('/settings', async (req, res) => {
  const org = orgOf(res);
  const body = req.body ?? {};
  const doc = await currentDoc(org.id);
  const set: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = text(body.name);
    if (!name) throw badRequest('Give the organization a name.');
    if (name.length > 80) throw badRequest('Keep the name under 80 characters.');
    set.name = name;
  }
  if (body.dailyCap !== undefined) set.dailyCap = dailyCap(body.dailyCap);
  if (body.businessName !== undefined) set.businessName = text(body.businessName);
  if (body.contactEmail !== undefined) set.contactEmail = contactEmail(body.contactEmail);

  // Credentials: blank token/secret fields mean "keep the saved one".
  const wabaId = body.wabaId !== undefined ? metaId(body.wabaId, 'WhatsApp Business Account ID', '102938475610293') : doc.wabaId;
  const phoneNumberId =
    body.phoneNumberId !== undefined ? metaId(body.phoneNumberId, 'phone number ID', '109283746501928') : doc.phoneNumberId;
  const newToken = text(body.accessToken);
  const newSecret = text(body.appSecret);
  const idsChanged = wabaId !== doc.wabaId || phoneNumberId !== doc.phoneNumberId;

  let check = null;
  let linkError: string | null = null;
  if (idsChanged || newToken || newSecret) {
    if (idsChanged && (await Campaign.exists({ orgId: org.id, status: { $in: ['SENDING', 'PAUSED'] } })))
      throw badRequest("Finish or cancel this organization's active campaigns before changing its WhatsApp account or number.");
    if (idsChanged) await assertWabaFree(wabaId, doc._id);
    const accessToken = newToken || org.conn?.accessToken;
    const appSecret = newSecret || org.appSecret;
    if (!accessToken || !appSecret) throw badRequest('The saved token or app secret can\'t be read. Paste both again.');
    const creds = { wabaId, phoneNumberId, accessToken, appSecret };
    check = await checkConnection(creds);
    Object.assign(set, { wabaId, phoneNumberId, ...encryptCredentials(creds) });
    await Organization.updateOne({ _id: org.id }, { $set: set });
    await rememberDisplay(org.id, check.phone);
    if (idsChanged || newToken) linkError = await linkApp(org.id, creds);
    invalidateTemplateCache(doc.wabaId);
  } else if (Object.keys(set).length) {
    await Organization.updateOne({ _id: org.id }, { $set: set });
  }

  forgetOrg(org.id);
  forgetAccountStatus(org.key);
  wakeDispatcher(org.key); // a raised daily limit applies straight away
  res.json({ organization: publicOrg(await currentDoc(org.id)), check, linkError });
});

/** Re-checks the saved credentials with Meta. */
orgSettingsRouter.post('/check', async (_req, res) => {
  const org = orgOf(res);
  if (!org.conn || !org.appSecret) throw badRequest(org.credentialsError ?? 'No credentials saved.');
  const check = await checkConnection({ ...org.conn, appSecret: org.appSecret });
  await rememberDisplay(org.id, check.phone);
  forgetAccountStatus(org.key);
  res.json(check);
});

/** Links the Meta app to the WhatsApp account again (subscribed_apps). */
orgSettingsRouter.post('/link', async (_req, res) => {
  const org = orgOf(res);
  if (!org.conn) throw badRequest(org.credentialsError ?? 'No credentials saved.');
  const error = await linkApp(org.id, org.conn);
  if (error) throw badRequest(`Meta didn't link the app: ${error}`);
  res.json({ ok: true });
});

/** Only an organization without campaigns can be deleted, so no sending history is ever lost. */
orgSettingsRouter.delete('/', async (_req, res) => {
  const org = orgOf(res);
  if (await Campaign.exists({ orgId: org.id }))
    throw badRequest("This organization has campaigns, so it can't be deleted.");
  await Promise.all([Contact.deleteMany({ orgId: org.id }), InboundMessage.deleteMany({ orgId: org.id })]);
  await Organization.deleteOne({ _id: org.id });
  forgetOrg(org.id);
  forgetAccountStatus(org.key);
  res.json({ ok: true });
});
