import { Schema, model, type Types } from 'mongoose';

export type OptOutSource = 'reply' | 'meta' | 'manual';

/** Suppression list, per organization. A contact is stored when they opt out or message the business. */
export interface ContactDoc {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  phone?: string;
  /** Business-scoped user id from Meta; present for users who hide their number behind a username. */
  bsuid?: string;
  name?: string;
  optedOut: boolean;
  optedOutAt?: Date;
  optOutSource?: OptOutSource;
  createdAt: Date;
  updatedAt: Date;
}

const contactSchema = new Schema<ContactDoc>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    phone: String,
    bsuid: String,
    name: String,
    optedOut: { type: Boolean, default: false },
    optedOutAt: Date,
    optOutSource: { type: String, enum: ['reply', 'meta', 'manual'] },
  },
  { timestamps: true },
);

// Opting out of one business doesn't opt you out of another, so uniqueness is per organization.
contactSchema.index({ orgId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
contactSchema.index({ orgId: 1, bsuid: 1 }, { unique: true, partialFilterExpression: { bsuid: { $type: 'string' } } });
contactSchema.index({ orgId: 1, optedOut: 1, optedOutAt: -1 });

/** Indexes from before organizations existed; they'd stop two businesses from both listing a number. */
export const LEGACY_CONTACT_INDEXES = ['phone_1', 'bsuid_1', 'optedOut_1'];

export const Contact = model<ContactDoc>('Contact', contactSchema);
