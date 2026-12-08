import type { Types } from 'mongoose';
import { CampaignMessage, type MessageStatus } from '../models/CampaignMessage.js';

export interface Counts {
  total: number;
  skipped: number;
  pending: number;
  /** Accepted by Meta, whatever happened next (except failure). */
  accepted: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  byStatus: Partial<Record<MessageStatus, number>>;
}

export function toCounts(byStatus: Partial<Record<MessageStatus, number>>): Counts {
  const n = (s: MessageStatus) => byStatus[s] ?? 0;
  return {
    total: Object.values(byStatus).reduce((sum, v) => sum + (v ?? 0), 0),
    skipped: n('SKIPPED'),
    pending: n('QUEUED') + n('SENDING'),
    accepted: n('ACCEPTED') + n('SENT') + n('DELIVERED') + n('READ'),
    sent: n('SENT') + n('DELIVERED') + n('READ'),
    delivered: n('DELIVERED') + n('READ'),
    read: n('READ'),
    failed: n('FAILED'),
    byStatus,
  };
}

/** Counts are computed from the messages themselves, so they can never drift. */
export async function countsByCampaign(ids: Types.ObjectId[]): Promise<Map<string, Counts>> {
  const rows = await CampaignMessage.aggregate<{ _id: { c: Types.ObjectId; s: MessageStatus }; n: number }>([
    { $match: { campaignId: { $in: ids } } },
    { $group: { _id: { c: '$campaignId', s: '$status' }, n: { $sum: 1 } } },
  ]);
  const grouped = new Map<string, Partial<Record<MessageStatus, number>>>();
  for (const id of ids) grouped.set(String(id), {});
  for (const row of rows) grouped.get(String(row._id.c))![row._id.s] = row.n;
  return new Map([...grouped].map(([id, byStatus]) => [id, toCounts(byStatus)]));
}

export async function breakdowns(campaignId: Types.ObjectId) {
  const [failureReasons, skipReasons] = await Promise.all([
    CampaignMessage.aggregate<{ _id: { code?: number; title?: string }; count: number }>([
      { $match: { campaignId, status: 'FAILED' } },
      { $group: { _id: { code: '$errorCode', title: '$errorTitle' }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
    CampaignMessage.aggregate<{ _id: string; count: number }>([
      { $match: { campaignId, status: 'SKIPPED' } },
      { $group: { _id: '$skipCategory', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);
  return {
    failureReasons: failureReasons.map((r) => ({ code: r._id.code, title: r._id.title, count: r.count })),
    skipReasons: skipReasons.map((r) => ({ category: r._id, count: r.count })),
  };
}
