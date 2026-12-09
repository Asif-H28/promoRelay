import type { Types } from 'mongoose';
import { CampaignMessage, STATUS_RANK, type MessageStatus } from '../models/CampaignMessage.js';
import { OrphanStatus, type MetaStatusError } from '../models/WebhookLog.js';
import { markOptedOut } from './contacts.js';

export interface StatusEvent {
  /** The organization whose Meta app signed the webhook: only its own messages are touched. */
  orgId: Types.ObjectId;
  wamid: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: Date;
  errors?: MetaStatusError[];
}

const TARGET: Record<StatusEvent['status'], MessageStatus> = {
  sent: 'SENT',
  delivered: 'DELIVERED',
  read: 'READ',
  failed: 'FAILED',
};

const TIMESTAMP_FIELD: Record<StatusEvent['status'], 'sentAt' | 'deliveredAt' | 'readAt' | 'failedAt'> = {
  sent: 'sentAt',
  delivered: 'deliveredAt',
  read: 'readAt',
  failed: 'failedAt',
};

/**
 * Applies a delivery status from a webhook. Statuses only move forward;
 * returns 'unknown' when no message has this id yet.
 */
export async function applyStatus(event: StatusEvent): Promise<'applied' | 'ignored' | 'unknown'> {
  // Never query with an empty id: Mongoose would drop the filter and match any message.
  if (typeof event.wamid !== 'string' || !event.wamid) return 'ignored';
  const message = await CampaignMessage.findOne({ wamid: event.wamid, orgId: event.orgId }).select('_id orgId phone').lean();
  if (!message) return 'unknown';

  const target = TARGET[event.status];
  const field = TIMESTAMP_FIELD[event.status];

  if (target === 'FAILED') {
    const error = event.errors?.[0];
    const result = await CampaignMessage.updateOne(
      { _id: message._id, statusRank: { $lt: STATUS_RANK.DELIVERED } },
      {
        $set: {
          status: 'FAILED',
          statusRank: STATUS_RANK.FAILED,
          failedAt: event.timestamp,
          errorCode: error?.code,
          errorTitle: error?.title ?? error?.message,
          errorDetails: error?.error_data?.details,
        },
      },
    );
    if (error?.code === 131050) await markOptedOut(message.orgId, { phone: message.phone }, 'meta');
    return result.modifiedCount ? 'applied' : 'ignored';
  }

  const rank = STATUS_RANK[target];
  const result = await CampaignMessage.updateOne(
    { _id: message._id, statusRank: { $lt: rank } },
    { $set: { status: target, statusRank: rank, [field]: event.timestamp } },
  );
  if (result.modifiedCount) return 'applied';

  // Arrived out of order (e.g. "delivered" after "read"): keep the timestamp anyway.
  await CampaignMessage.updateOne(
    { _id: message._id, [field]: { $exists: false }, status: { $ne: 'FAILED' } },
    { $set: { [field]: event.timestamp } },
  );
  return 'ignored';
}

/** Saves a status whose message id we haven't stored yet. */
export async function parkStatus(event: StatusEvent): Promise<void> {
  await OrphanStatus.create({
    orgId: event.orgId,
    wamid: event.wamid,
    status: event.status,
    timestamp: event.timestamp,
    metaErrors: event.errors,
  });
}

/** Applies any statuses that arrived before the sender saved this message id. */
export async function applyParkedStatuses(wamid: string, orgId: Types.ObjectId): Promise<void> {
  // Statuses parked before organizations existed have no orgId; they belong to whoever sent the message.
  const filter = { wamid, $or: [{ orgId }, { orgId: { $exists: false } }] };
  const parked = await OrphanStatus.find(filter).lean();
  if (!parked.length) return;
  parked.sort((a, b) => STATUS_RANK[TARGET[a.status]] - STATUS_RANK[TARGET[b.status]]);
  for (const p of parked) {
    await applyStatus({ orgId, wamid, status: p.status, timestamp: p.timestamp, errors: p.metaErrors });
  }
  await OrphanStatus.deleteMany(filter);
}
