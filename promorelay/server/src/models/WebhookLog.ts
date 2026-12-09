import { Schema, model, type Types } from 'mongoose';

/** Raw webhook payloads, kept 14 days for debugging. */
const webhookEventSchema = new Schema(
  { orgId: { type: Schema.Types.ObjectId, ref: 'Organization' }, payload: Schema.Types.Mixed },
  { timestamps: { createdAt: true, updatedAt: false } },
);
webhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 14 * 24 * 60 * 60 });

export const WebhookEvent = model('WebhookEvent', webhookEventSchema);

/**
 * A status webhook can arrive before the sender has saved the message id.
 * Such updates wait here and are applied once the id is stored (kept 2 days).
 */
export interface OrphanStatusDoc {
  orgId?: Types.ObjectId;
  wamid: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: Date;
  metaErrors?: MetaStatusError[];
  createdAt: Date;
}

export interface MetaStatusError {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
}

const orphanStatusSchema = new Schema<OrphanStatusDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    wamid: { type: String, required: true, index: true },
    status: { type: String, required: true },
    timestamp: { type: Date, required: true },
    metaErrors: Schema.Types.Mixed,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
orphanStatusSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 24 * 60 * 60 });

export const OrphanStatus = model<OrphanStatusDoc>('OrphanStatus', orphanStatusSchema);
