// Shapes returned by the server (see server/src).

export type HeaderFormat = 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION';
export type FieldKind = 'text' | 'url_suffix' | 'coupon_code';

export interface TemplateField {
  key: string;
  location: 'header' | 'body' | 'button';
  variable: string;
  buttonIndex?: number;
  kind: FieldKind;
  label: string;
  example?: string;
}

export interface TemplateButton {
  index: number;
  type: string;
  text: string;
  url?: string;
  phoneNumber?: string;
}

export interface TemplateInfo {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  parameterFormat: 'POSITIONAL' | 'NAMED';
  header: { format: HeaderFormat; text?: string; exampleUrl?: string };
  body: string;
  footer?: string;
  buttons: TemplateButton[];
  fields: TemplateField[];
  sendable: boolean;
  problem?: string;
}

export type FieldMapping =
  | { source: 'column'; column: string; fallback?: string }
  | { source: 'static'; value: string };

export type Mapping = Record<string, FieldMapping>;

export interface HeaderMedia {
  mediaId?: string;
  link?: string;
  filename?: string;
  /** Local object URL for the preview; never sent to the server. */
  previewUrl?: string;
}

export interface RecipientSummary {
  total: number;
  ready: number;
  invalid: number;
  duplicates: number;
  optedOut: number;
}

export interface SampleRow {
  rowNumber: number;
  data: Record<string, string>;
  phone: string;
}

export interface SkippedRow {
  rowNumber: number;
  value: string;
  reason: string;
  category: string;
}

export interface Inspection {
  fileName: string;
  headers: string[];
  totalRows: number;
  phoneColumn: string | null;
  summary: RecipientSummary | null;
  sampleRows: SampleRow[];
  skippedSamples: SkippedRow[];
}

export type CampaignStatus = 'SENDING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
export type MessageStatus = 'QUEUED' | 'SENDING' | 'ACCEPTED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'SKIPPED';

export interface Counts {
  total: number;
  skipped: number;
  pending: number;
  accepted: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  byStatus: Partial<Record<MessageStatus, number>>;
}

export interface CampaignSummary {
  _id: string;
  name: string;
  status: CampaignStatus;
  pauseReason?: string;
  waitingReason?: string;
  template: { name: string; language: string; category: string };
  fileName: string;
  totals: { rows: number; queued: number; skipped: number };
  createdAt: string;
  completedAt?: string;
  counts?: Counts;
}

export interface CampaignDetail extends CampaignSummary {
  template: { name: string; language: string; category: string; info: TemplateInfo };
  phoneColumn: string;
  headerMedia?: { mediaId?: string; link?: string; filename?: string };
  failureReasons: Array<{ code?: number; title?: string; count: number }>;
  skipReasons: Array<{ category: string; count: number }>;
}

export interface MessageRow {
  _id: string;
  rowNumber: number;
  phone: string;
  status: MessageStatus;
  wamid?: string;
  attempts: number;
  errorCode?: number;
  errorTitle?: string;
  errorDetails?: string;
  skipReason?: string;
  acceptedAt?: string;
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  failedAt?: string;
  updatedAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface Usage {
  cap: number;
  used: number;
  remaining: number;
  nextSlotAt: string | null;
}

export type AccountStatus =
  | { ok: true; displayPhoneNumber?: string; verifiedName?: string; qualityRating?: string }
  | { ok: false; error: string };

export interface Overview {
  account: AccountStatus;
  usage: Usage;
  campaigns: CampaignSummary[];
}

export interface AppConfig {
  dailyCap: number;
  maxPerSecond: number;
  costPerMessage: number | null;
  currency: string;
  defaultCountry: string;
}

export interface ContactRow {
  _id: string;
  phone?: string;
  bsuid?: string;
  name?: string;
  optedOut: boolean;
  optedOutAt?: string;
  optOutSource?: 'reply' | 'meta' | 'manual';
}

export interface Reply {
  _id: string;
  from?: string;
  bsuid?: string;
  name?: string;
  type: string;
  text: string;
  action?: 'opt_out' | 'opt_in';
  receivedAt: string;
}

export interface DryRunResult {
  dryRun: true;
  rows: number;
  queued: number;
  skipped: Partial<Record<string, number>>;
}

export interface Organization {
  _id: string;
  name: string;
  slug: string;
  wabaId: string;
  phoneNumberId: string;
  dailyCap: number;
  businessName: string;
  contactEmail: string;
  display: { phoneNumber?: string; verifiedName?: string; qualityRating?: string; checkedAt?: string } | null;
  subscribedAt: string | null;
  /** Last 4 characters of the saved token, so you can tell which one is in use. */
  tokenHint: string | null;
  credentialsOk: boolean;
  createdAt: string;
  sendingCampaigns?: number;
  pausedCampaigns?: number;
}

export interface ConnectionCheck {
  phone: { display_phone_number?: string; verified_name?: string; quality_rating?: string };
  templates: { total: number; sendable: number };
  appSecret: { ok: boolean | null; message?: string };
}

export interface WebhookInfo {
  callbackUrl: string;
  verifyToken: string;
  origin: string;
}

export interface OrgSettings {
  organization: Organization;
  webhook: WebhookInfo;
  privacyUrl: string;
}

export interface OrgCreated {
  organization: Organization;
  check: ConnectionCheck;
  linkError: string | null;
  webhook: WebhookInfo;
}
