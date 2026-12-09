import { Schema, model, type Types } from 'mongoose';

export const MESSAGE_STATUSES = [
  'QUEUED', // waiting to be sent
  'SENDING', // request to Meta in flight
  'ACCEPTED', // Meta returned a message id
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'SKIPPED', // never sent: invalid, duplicate, opted out, cancelled...
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** Statuses only move forward, so a late "delivered" webhook can't undo "read". */
export const STATUS_RANK: Record<MessageStatus, number> = {
  QUEUED: 0,
  SENDING: 1,
  ACCEPTED: 2,
  SENT: 3,
  DELIVERED: 4,
  READ: 5,
  FAILED: 9,
  SKIPPED: 9,
};

export const SKIP_CATEGORIES = ['invalid', 'duplicate', 'opted_out', 'missing_value', 'too_long', 'cancelled'] as const;
export type SkipCategory = (typeof SKIP_CATEGORIES)[number];

export interface CampaignMessageDoc {
  _id: Types.ObjectId;
  /** Copied from the campaign so the daily limit can be counted per number without a join. */
  orgId: Types.ObjectId;
  campaignId: Types.ObjectId;
  rowNumber: number;
  phone: string;
  status: MessageStatus;
  statusRank: number;
  components?: Record<string, unknown>[];
  skipCategory?: SkipCategory;
  skipReason?: string;
  wamid?: string;
  attempts: number;
  nextAttemptAt: Date;
  errorCode?: number;
  errorTitle?: string;
  errorDetails?: string;
  acceptedAt?: Date;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const messageSchema = new Schema<CampaignMessageDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    campaignId: { type: Schema.Types.ObjectId, ref: 'Campaign', required: true },
    rowNumber: { type: Number, required: true },
    phone: { type: String, required: true },
    status: { type: String, enum: MESSAGE_STATUSES, default: 'QUEUED' },
    statusRank: { type: Number, default: 0 },
    components: Schema.Types.Mixed,
    skipCategory: { type: String, enum: SKIP_CATEGORIES },
    skipReason: String,
    wamid: { type: String, unique: true, sparse: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date(0) },
    errorCode: Number,
    errorTitle: String,
    errorDetails: String,
    acceptedAt: Date,
    sentAt: Date,
    deliveredAt: Date,
    readAt: Date,
    failedAt: Date,
  },
  { timestamps: true },
);

// Dispatcher: next queued rows of a campaign, in file order. Also serves the status filter in the UI.
messageSchema.index({ campaignId: 1, status: 1, rowNumber: 1 });
messageSchema.index({ campaignId: 1, rowNumber: 1 });
// Daily limit: unique recipients each organization's number reached in the last 24 hours.
messageSchema.index({ orgId: 1, acceptedAt: 1 });

export const CampaignMessage = model<CampaignMessageDoc>('CampaignMessage', messageSchema);
