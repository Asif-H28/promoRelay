import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { normalizePhone } from '../lib/phone.js';
import type { SkipCategory } from '../models/CampaignMessage.js';
import { findOptedOut } from './contacts.js';
import type { ParsedRow } from './fileParser.js';

export interface ClassifiedRow extends ParsedRow {
  rawPhone: string;
  phone?: string;
  skip?: { category: SkipCategory; reason: string };
}

export interface RecipientSummary {
  total: number;
  ready: number;
  invalid: number;
  duplicates: number;
  optedOut: number;
}

/** Normalizes numbers, removes duplicates and people on the opt-out list. */
export async function classifyRows(
  orgId: Types.ObjectId,
  rows: ParsedRow[],
  phoneColumn: string,
): Promise<{ rows: ClassifiedRow[]; summary: RecipientSummary }> {
  const firstSeen = new Map<string, number>();

  const classified: ClassifiedRow[] = rows.map((row) => {
    const rawPhone = row.data[phoneColumn] ?? '';
    const result = normalizePhone(rawPhone, env.defaultCountry);
    if (!result.ok) return { ...row, rawPhone, skip: { category: 'invalid', reason: result.reason } };
    const previous = firstSeen.get(result.phone);
    if (previous !== undefined)
      return { ...row, rawPhone, phone: result.phone, skip: { category: 'duplicate', reason: `Same number as row ${previous}` } };
    firstSeen.set(result.phone, row.rowNumber);
    return { ...row, rawPhone, phone: result.phone };
  });

  const optedOut = await findOptedOut(orgId, [...firstSeen.keys()]);
  for (const row of classified) {
    if (!row.skip && row.phone && optedOut.has(row.phone))
      row.skip = { category: 'opted_out', reason: 'On your opt-out list' };
  }

  const count = (category: SkipCategory) => classified.filter((r) => r.skip?.category === category).length;
  return {
    rows: classified,
    summary: {
      total: classified.length,
      ready: classified.filter((r) => !r.skip).length,
      invalid: count('invalid'),
      duplicates: count('duplicate'),
      optedOut: count('opted_out'),
    },
  };
}

const STRONG_NAME = /phone|mobile|whats\s*app|wa\s*number/i;
const WEAK_NAME = /contact|cell|msisdn|number|no\.?$/i;

function phoneScore(rows: ParsedRow[], header: string): number {
  const sample = rows
    .slice(0, 50)
    .map((r) => r.data[header])
    .filter(Boolean);
  if (!sample.length) return 0;
  return sample.filter((v) => normalizePhone(v, env.defaultCountry).ok).length / sample.length;
}

/** Picks the column that most likely holds phone numbers. */
export function guessPhoneColumn(headers: string[], rows: ParsedRow[]): string | null {
  const strong = headers.find((h) => STRONG_NAME.test(h));
  if (strong) return strong;
  const weak = headers.find((h) => WEAK_NAME.test(h) && phoneScore(rows, h) >= 0.5);
  if (weak) return weak;

  let best: string | null = null;
  let bestScore = 0;
  for (const header of headers) {
    const score = phoneScore(rows, header);
    if (score > bestScore) {
      best = header;
      bestScore = score;
    }
  }
  return bestScore >= 0.5 ? best : null;
}
