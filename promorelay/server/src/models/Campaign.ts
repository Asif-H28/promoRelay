import { Schema, model, type Types } from 'mongoose';
import type { Mapping, TemplateInfo } from '../lib/template.js';

export const CAMPAIGN_STATUSES = ['SENDING', 'PAUSED', 'COMPLETED', 'CANCELLED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export interface CampaignDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  name: string;
  status: CampaignStatus;
  /** Why sending stopped (set by you, by Meta errors, or by a template status change). */
  pauseReason?: string;
  /** Shown while the campaign waits for the daily limit to free up. */
  waitingReason?: string;
  template: {
    metaId: string;
    name: string;
    language: string;
    category: string;
    info: TemplateInfo;
  };
  headerMedia?: { mediaId?: string; link?: string; filename?: string };
  mapping: Mapping;
  fileName: string;
  phoneColumn: string;
  totals: { rows: number; queued: number; skipped: number };
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const campaignSchema = new Schema<CampaignDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true },
    status: { type: String, enum: CAMPAIGN_STATUSES, default: 'SENDING', index: true },
    pauseReason: String,
    waitingReason: String,
    template: {
      metaId: String,
      name: { type: String, required: true },
      language: { type: String, required: true },
      category: String,
      info: Schema.Types.Mixed,
    },
    headerMedia: { mediaId: String, link: String, filename: String },
    mapping: Schema.Types.Mixed,
    fileName: String,
    phoneColumn: String,
    totals: { rows: Number, queued: Number, skipped: Number },
    completedAt: Date,
  },
  { timestamps: true, minimize: false },
);

campaignSchema.index({ orgId: 1, createdAt: -1 });
// Send loop: the oldest sending campaign of each organization.
campaignSchema.index({ orgId: 1, status: 1, createdAt: 1 });

export const Campaign = model<CampaignDoc>('Campaign', campaignSchema);
