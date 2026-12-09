import { Router } from 'express';
import { isValidObjectId } from 'mongoose';
import { env } from '../config/env.js';
import { badRequest, notFound } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { Contact } from '../models/Contact.js';
import { InboundMessage } from '../models/InboundMessage.js';
import { markOptedOut } from '../services/contacts.js';
import { orgOf } from './orgScope.js';

export const contactsRouter = Router();

function paging(query: Record<string, unknown>) {
  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
  const page = Math.max(Number(query.page) || 1, 1);
  return { limit, page, skip: (page - 1) * limit };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

contactsRouter.get('/opt-outs', async (req, res) => {
  const { limit, page, skip } = paging(req.query);
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const filter: Record<string, unknown> = { orgId: orgOf(res).id, optedOut: true };
  if (q) {
    const pattern = new RegExp(escapeRegex(q.replace(/^\+/, '')), 'i');
    filter.$or = [{ phone: pattern }, { name: pattern }];
  }
  const [items, total] = await Promise.all([
    Contact.find(filter).sort({ optedOutAt: -1 }).skip(skip).limit(limit).lean(),
    Contact.countDocuments(filter),
  ]);
  res.json({ items, total, page, limit });
});

contactsRouter.post('/opt-outs', async (req, res) => {
  const text = typeof req.body?.numbers === 'string' ? req.body.numbers : '';
  const entries = text
    .split(/[\n,;]+/)
    .map((s: string) => s.trim())
    .filter(Boolean);
  if (!entries.length) throw badRequest('Paste at least one phone number.');
  if (entries.length > 5000) throw badRequest('Add at most 5,000 numbers at a time.');

  const invalid: string[] = [];
  const phones = new Set<string>();
  for (const entry of entries) {
    const result = normalizePhone(entry, env.defaultCountry);
    if (result.ok) phones.add(result.phone);
    else invalid.push(entry);
  }
  const { id: orgId } = orgOf(res);
  for (const phone of phones) await markOptedOut(orgId, { phone }, 'manual');
  res.json({ added: phones.size, invalid });
});

contactsRouter.delete('/opt-outs/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw notFound('Contact not found');
  const result = await Contact.updateOne(
    { _id: req.params.id, orgId: orgOf(res).id },
    { $set: { optedOut: false }, $unset: { optedOutAt: 1, optOutSource: 1 } },
  );
  if (!result.matchedCount) throw notFound('Contact not found');
  res.json({ ok: true });
});

contactsRouter.get('/replies', async (req, res) => {
  const { limit, page, skip } = paging(req.query);
  const filter = { orgId: orgOf(res).id };
  const [items, total] = await Promise.all([
    InboundMessage.find(filter).sort({ receivedAt: -1 }).skip(skip).limit(limit).lean(),
    InboundMessage.countDocuments(filter),
  ]);
  res.json({ items, total, page, limit });
});
