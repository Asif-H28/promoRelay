import { isValidObjectId, Types } from 'mongoose';
import { env } from '../config/env.js';
import { badRequest } from '../lib/errors.js';
import { decryptSecret, encryptSecret, SecretUnreadableError } from '../lib/secrets.js';
import { Campaign } from '../models/Campaign.js';
import { CampaignMessage } from '../models/CampaignMessage.js';
import { Contact, LEGACY_CONTACT_INDEXES } from '../models/Contact.js';
import { InboundMessage } from '../models/InboundMessage.js';
import { Organization, type OrganizationDoc } from '../models/Organization.js';
import {
  checkAppSecret,
  describeMetaError,
  getPhoneNumberInfo,
  getTemplates,
  getWabaPhoneNumberIds,
  MetaApiError,
  MetaNetworkError,
  subscribeApp,
  type MetaConnection,
  type PhoneNumberInfo,
} from './whatsapp.js';

/** An organization as the server works with it: ids plus decrypted credentials. */
export interface Org {
  id: Types.ObjectId;
  key: string;
  name: string;
  slug: string;
  wabaId: string;
  dailyCap: number;
  /** null when the saved secrets can't be decrypted; `credentialsError` says why. */
  conn: MetaConnection | null;
  appSecret: string | null;
  credentialsError?: string;
}

/* ---------- Loading (cached briefly; the send loop asks every second) ---------- */

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; org: Org | null }>();

function toOrg(doc: OrganizationDoc): Org {
  const base = { id: doc._id, key: String(doc._id), name: doc.name, slug: doc.slug, wabaId: doc.wabaId, dailyCap: doc.dailyCap };
  try {
    const conn = { wabaId: doc.wabaId, phoneNumberId: doc.phoneNumberId, accessToken: decryptSecret(doc.accessTokenEnc) };
    return { ...base, conn, appSecret: decryptSecret(doc.appSecretEnc) };
  } catch (err) {
    if (!(err instanceof SecretUnreadableError)) throw err;
    return { ...base, conn: null, appSecret: null, credentialsError: err.message };
  }
}

export async function getOrg(id: string | Types.ObjectId): Promise<Org | null> {
  const key = String(id);
  if (!isValidObjectId(key)) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.org;
  const doc = await Organization.findById(key).lean();
  const org = doc ? toOrg(doc) : null;
  cache.set(key, { at: Date.now(), org });
  return org;
}

export function forgetOrg(id: string | Types.ObjectId): void {
  cache.delete(String(id));
}

/** Organizations whose WhatsApp accounts appear in a webhook, with their app secrets. */
export async function orgsForWabaIds(wabaIds: string[]): Promise<Org[]> {
  const docs = await Organization.find(wabaIds.length ? { wabaId: { $in: wabaIds } } : {}).lean();
  return docs.map(toOrg);
}

/** Throws a readable error when an organization can't talk to Meta. */
export function connectionOf(org: Org): MetaConnection {
  if (!org.conn) throw badRequest(org.credentialsError ?? 'This organization has no WhatsApp credentials.');
  return org.conn;
}

/* ---------- What the browser sees (never tokens or secrets) ---------- */

export function publicOrg(doc: OrganizationDoc) {
  let tokenHint: string | null = null;
  try {
    tokenHint = `…${decryptSecret(doc.accessTokenEnc).slice(-4)}`;
  } catch {
    tokenHint = null;
  }
  return {
    _id: String(doc._id),
    name: doc.name,
    slug: doc.slug,
    wabaId: doc.wabaId,
    phoneNumberId: doc.phoneNumberId,
    dailyCap: doc.dailyCap,
    businessName: doc.businessName ?? '',
    contactEmail: doc.contactEmail ?? '',
    display: doc.display ?? null,
    subscribedAt: doc.subscribedAt ?? null,
    tokenHint,
    credentialsOk: tokenHint !== null,
    createdAt: doc.createdAt,
  };
}

export async function rememberDisplay(orgId: Types.ObjectId, info: PhoneNumberInfo): Promise<void> {
  await Organization.updateOne(
    { _id: orgId },
    {
      $set: {
        display: {
          phoneNumber: info.display_phone_number,
          verifiedName: info.verified_name,
          qualityRating: info.quality_rating,
          checkedAt: new Date(),
        },
      },
    },
  );
}

/* ---------- Checking credentials with Meta ---------- */

export interface Credentials {
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
}

export interface ConnectionCheck {
  phone: PhoneNumberInfo;
  templates: { total: number; sendable: number };
  /** null when Meta couldn't be asked (network); the secret may still be fine. */
  appSecret: { ok: boolean | null; message?: string };
}

const metaMessage = (err: unknown) =>
  err instanceof MetaApiError || err instanceof MetaNetworkError ? describeMetaError(err) : String(err);

/** Proves the token can read this number and its templates, and that the app secret matches. */
export async function checkConnection(creds: Credentials): Promise<ConnectionCheck> {
  const conn: MetaConnection = { wabaId: creds.wabaId, phoneNumberId: creds.phoneNumberId, accessToken: creds.accessToken };

  let phone: PhoneNumberInfo;
  try {
    phone = await getPhoneNumberInfo(conn);
  } catch (err) {
    throw badRequest(`Meta didn't accept the phone number ID with this token: ${metaMessage(err)}`);
  }

  let numbers: string[];
  try {
    numbers = await getWabaPhoneNumberIds(conn);
  } catch (err) {
    throw badRequest(`Meta didn't accept the WhatsApp Business Account ID with this token: ${metaMessage(err)}`);
  }
  if (!numbers.includes(creds.phoneNumberId))
    throw badRequest(
      "That phone number isn't in that WhatsApp Business Account. Copy both IDs from the same Meta app (Use cases → Customize → Step 1).",
    );

  const templates = await getTemplates(conn, true).catch((err) => {
    throw badRequest(`Couldn't read the templates: ${metaMessage(err)}`);
  });

  let appSecret: ConnectionCheck['appSecret'];
  try {
    await checkAppSecret(conn, creds.appSecret);
    appSecret = { ok: true };
  } catch (err) {
    appSecret =
      err instanceof MetaApiError
        ? { ok: false, message: `Meta says the app secret doesn't match this token's app (${err.message}). Webhooks would be rejected.` }
        : { ok: null, message: metaMessage(err) };
  }

  return { phone, templates: { total: templates.length, sendable: templates.filter((t) => t.sendable).length }, appSecret };
}

/** Links the Meta app to the WhatsApp account. Returns an error message instead of throwing. */
export async function linkApp(orgId: Types.ObjectId, conn: MetaConnection): Promise<string | null> {
  try {
    await subscribeApp(conn);
    await Organization.updateOne({ _id: orgId }, { $set: { subscribedAt: new Date() } });
    return null;
  } catch (err) {
    return metaMessage(err);
  }
}

/* ---------- Creating ---------- */

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'org'
  );
}

export async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await Organization.exists({ slug }))) return slug;
  }
}

export function encryptCredentials(creds: Pick<Credentials, 'accessToken' | 'appSecret'>) {
  return { accessTokenEnc: encryptSecret(creds.accessToken), appSecretEnc: encryptSecret(creds.appSecret) };
}

/* ---------- Startup: first organization and data from before organizations ---------- */

/**
 * Safe to run on every start. If there are no organizations and the META_* settings exist,
 * they become the first organization. Records saved before organizations existed are then
 * assigned to the oldest organization, and old indexes that assumed one business are dropped.
 */
export async function prepareOrganizations(): Promise<void> {
  let first = await Organization.findOne().sort({ createdAt: 1 }).lean();
  const boot = env.meta.bootstrap;
  if (!first && boot) {
    const name = env.business.name ?? 'My business';
    const created = await Organization.create({
      name,
      slug: await uniqueSlug(name),
      wabaId: boot.wabaId,
      phoneNumberId: boot.phoneNumberId,
      ...encryptCredentials(boot),
      dailyCap: env.dailyRecipientCap,
      businessName: env.business.name ?? undefined,
      contactEmail: env.business.contactEmail ?? undefined,
      // The existing Meta app was linked by hand during setup.
      subscribedAt: new Date(),
    });
    first = created.toObject();
    console.log(`[orgs] created organization "${name}" from the META_* settings`);
  }

  await dropLegacyContactIndexes();
  if (!first) {
    console.log('[orgs] no organizations yet: create one in the app');
    return;
  }

  const orphan = { orgId: { $exists: false } };
  const set = { $set: { orgId: first._id } };
  const results = await Promise.all([
    Campaign.updateMany(orphan, set),
    CampaignMessage.updateMany(orphan, set),
    Contact.updateMany(orphan, set),
    InboundMessage.updateMany(orphan, set),
  ]);
  const moved = results.reduce((sum, r) => sum + r.modifiedCount, 0);
  if (moved) console.log(`[orgs] assigned ${moved} existing record(s) to "${first.name}"`);
}

async function dropLegacyContactIndexes(): Promise<void> {
  let existing: string[];
  try {
    existing = (await Contact.collection.indexes()).map((i) => i.name ?? '');
  } catch {
    return; // collection doesn't exist yet
  }
  for (const name of LEGACY_CONTACT_INDEXES) {
    if (existing.includes(name)) {
      await Contact.collection.dropIndex(name);
      console.log(`[orgs] dropped old index contacts.${name}`);
    }
  }
}
