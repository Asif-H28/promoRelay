import { Schema, model, type Types } from 'mongoose';

export type OptOutSource = 'reply' | 'meta' | 'manual';

/** Suppression list. A contact is stored when they opt out or message the business. */
export interface ContactDoc {
  _id: Types.ObjectId;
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
    phone: { type: String, unique: true, sparse: true },
    bsuid: { type: String, unique: true, sparse: true },
    name: String,
    optedOut: { type: Boolean, default: false, index: true },
    optedOutAt: Date,
    optOutSource: { type: String, enum: ['reply', 'meta', 'manual'] },
  },
  { timestamps: true },
);

export const Contact = model<ContactDoc>('Contact', contactSchema);
