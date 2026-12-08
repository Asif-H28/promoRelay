import { Schema, model, type Types } from 'mongoose';

export interface InboundMessageDoc {
  _id: Types.ObjectId;
  wamid: string;
  from?: string;
  bsuid?: string;
  name?: string;
  type: string;
  text: string;
  action?: 'opt_out' | 'opt_in';
  receivedAt: Date;
}

const inboundSchema = new Schema<InboundMessageDoc>({
  wamid: { type: String, required: true, unique: true },
  from: String,
  bsuid: String,
  name: String,
  type: String,
  text: String,
  action: { type: String, enum: ['opt_out', 'opt_in'] },
  receivedAt: { type: Date, required: true },
});

inboundSchema.index({ receivedAt: -1 });

export const InboundMessage = model<InboundMessageDoc>('InboundMessage', inboundSchema);
