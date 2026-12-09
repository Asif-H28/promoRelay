import { Schema, model, type Types } from 'mongoose';

/**
 * One business you send for: its own WhatsApp Business Account, number and Meta app.
 * Everything else (campaigns, messages, opt-outs, replies) belongs to exactly one organization.
 */
export interface OrganizationDoc {
  _id: Types.ObjectId;
  name: string;
  /** Used in page addresses (/o/<slug>) and the public privacy page (/privacy/<slug>). Never changes. */
  slug: string;
  wabaId: string;
  phoneNumberId: string;
  /** Encrypted with lib/secrets.ts; never sent to the browser. */
  accessTokenEnc: string;
  appSecretEnc: string;
  /** Unique people per rolling 24 hours: this number's Meta messaging limit. */
  dailyCap: number;
  /** Shown on the organization's privacy page. */
  businessName?: string;
  contactEmail?: string;
  /** Last details Meta reported for the number, for the switcher and lists. */
  display?: { phoneNumber?: string; verifiedName?: string; qualityRating?: string; checkedAt?: Date };
  /** When PromoRelay last linked the Meta app to this WhatsApp account (subscribed_apps). */
  subscribedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const organizationSchema = new Schema<OrganizationDoc>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    wabaId: { type: String, required: true, unique: true, trim: true },
    phoneNumberId: { type: String, required: true, trim: true },
    accessTokenEnc: { type: String, required: true },
    appSecretEnc: { type: String, required: true },
    dailyCap: { type: Number, required: true, min: 1 },
    businessName: { type: String, trim: true },
    contactEmail: { type: String, trim: true },
    display: { phoneNumber: String, verifiedName: String, qualityRating: String, checkedAt: Date },
    subscribedAt: Date,
  },
  { timestamps: true },
);

export const Organization = model<OrganizationDoc>('Organization', organizationSchema);
