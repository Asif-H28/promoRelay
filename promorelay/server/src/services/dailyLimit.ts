import type { Types } from 'mongoose';
import { CampaignMessage } from '../models/CampaignMessage.js';

export interface DailyUsage {
  cap: number;
  used: number;
  remaining: number;
  /** When the oldest recipient in the window drops out, freeing a slot. */
  nextSlotAt: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Unique people one organization's number messaged in the last 24 hours, counted from this app's sends.
 * Meta enforces its own limit too; messages sent from other tools aren't counted here.
 */
export async function getDailyUsage(org: { id: Types.ObjectId; dailyCap: number }): Promise<DailyUsage> {
  const since = new Date(Date.now() - DAY_MS);
  const [row] = await CampaignMessage.aggregate<{ count: number; oldest: Date }>([
    { $match: { orgId: org.id, acceptedAt: { $gte: since } } },
    { $group: { _id: '$phone', first: { $min: '$acceptedAt' } } },
    { $group: { _id: null, count: { $sum: 1 }, oldest: { $min: '$first' } } },
  ]);
  const used = row?.count ?? 0;
  const cap = org.dailyCap;
  return {
    cap,
    used,
    remaining: Math.max(0, cap - used),
    nextSlotAt: row ? new Date(new Date(row.oldest).getTime() + DAY_MS) : null,
  };
}
