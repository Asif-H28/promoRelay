import type { Types } from 'mongoose';
import { Contact, type OptOutSource } from '../models/Contact.js';

const CHUNK = 5000;

/** Returns the subset of `phones` on this organization's opt-out list. */
export async function findOptedOut(orgId: Types.ObjectId, phones: string[]): Promise<Set<string>> {
  const result = new Set<string>();
  for (let i = 0; i < phones.length; i += CHUNK) {
    const docs = await Contact.find({ orgId, phone: { $in: phones.slice(i, i + CHUNK) }, optedOut: true })
      .select('phone')
      .lean();
    for (const doc of docs) if (doc.phone) result.add(doc.phone);
  }
  return result;
}

interface Who {
  phone?: string;
  bsuid?: string;
  name?: string;
}

function filterFor(orgId: Types.ObjectId, who: Who) {
  return who.phone ? { orgId, phone: who.phone } : { orgId, bsuid: who.bsuid };
}

export async function markOptedOut(orgId: Types.ObjectId, who: Who, source: OptOutSource): Promise<void> {
  if (!who.phone && !who.bsuid) return;
  const set: Record<string, unknown> = { optedOut: true, optedOutAt: new Date(), optOutSource: source };
  if (who.phone && who.bsuid) set.bsuid = who.bsuid;
  if (who.name) set.name = who.name;
  await Contact.updateOne(filterFor(orgId, who), { $set: set }, { upsert: true });
}

export async function markOptedIn(orgId: Types.ObjectId, who: Who): Promise<void> {
  if (!who.phone && !who.bsuid) return;
  await Contact.updateOne(filterFor(orgId, who), { $set: { optedOut: false }, $unset: { optedOutAt: 1, optOutSource: 1 } });
}

/** Remembers a person's name / username id when they message us, without touching opt-out state. */
export async function rememberContact(orgId: Types.ObjectId, who: Who): Promise<void> {
  if (!who.phone && !who.bsuid) return;
  const set: Record<string, unknown> = {};
  if (who.name) set.name = who.name;
  if (who.phone && who.bsuid) set.bsuid = who.bsuid;
  const update = Object.keys(set).length
    ? { $set: set, $setOnInsert: { optedOut: false } }
    : { $setOnInsert: { optedOut: false } };
  await Contact.updateOne(filterFor(orgId, who), update, { upsert: true });
}
