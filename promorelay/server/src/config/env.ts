import { createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { CountryCode } from 'libphonenumber-js';

// Local development reads server/.env. On Render the variables come from the dashboard.
const envPath = path.resolve(process.cwd(), '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const missing: string[] = [];

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    missing.push(name);
    return '';
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

function positiveNumber(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    console.error(`${name} must be a positive number (got "${raw}")`);
    process.exit(1);
  }
  return value;
}

const costRaw = process.env.COST_PER_MARKETING_MESSAGE?.trim();
const sessionSecret = required('SESSION_SECRET');

/**
 * META_WABA_ID, META_PHONE_NUMBER_ID, META_ACCESS_TOKEN and META_APP_SECRET are optional.
 * When the database has no organizations yet, they create the first one (existing installs
 * become organization #1). After that, organizations are managed in the app.
 */
function bootstrapConnection() {
  const names = ['META_WABA_ID', 'META_PHONE_NUMBER_ID', 'META_ACCESS_TOKEN', 'META_APP_SECRET'] as const;
  const values = names.map((n) => process.env[n]?.trim() ?? '');
  if (values.every((v) => !v)) return null;
  if (values.some((v) => !v)) {
    console.warn(`Ignoring the META_* settings: ${names.filter((_, i) => !values[i]).join(', ')} missing. Add organizations in the app instead.`);
    return null;
  }
  const [wabaId, phoneNumberId, accessToken, appSecret] = values;
  return { wabaId, phoneNumberId, accessToken, appSecret };
}

export const env = {
  isProduction: process.env.NODE_ENV === 'production',
  port: positiveNumber('PORT', 5000),
  mongoUri: required('MONGODB_URI'),
  appPassword: required('APP_PASSWORD'),
  sessionSecret,
  meta: {
    // Overridable only so tests can point at a fake Graph API.
    apiBaseUrl: optional('META_API_BASE_URL', 'https://graph.facebook.com').replace(/\/+$/, ''),
    graphVersion: optional('META_GRAPH_VERSION', 'v25.0'),
    /** One verify token for the shared webhook address; every organization's Meta app uses it. */
    webhookVerifyToken: optional(
      'META_WEBHOOK_VERIFY_TOKEN',
      createHmac('sha256', sessionSecret || 'unset').update('webhook-verify-token').digest('hex').slice(0, 32),
    ),
    bootstrap: bootstrapConnection(),
  },
  /** Default daily limit for new organizations; each organization can change its own. */
  dailyRecipientCap: Math.floor(positiveNumber('DAILY_UNIQUE_RECIPIENT_CAP', 250)),
  maxMessagesPerSecond: Math.min(Math.floor(positiveNumber('MAX_MESSAGES_PER_SECOND', 20)), 80),
  defaultCountry: optional('DEFAULT_COUNTRY', 'IN').toUpperCase() as CountryCode,
  costPerMessage: costRaw && Number.isFinite(Number(costRaw)) ? Number(costRaw) : null,
  currency: optional('CURRENCY', 'INR'),
  // Copied into the first organization's privacy page details (Meta needs a privacy policy URL to publish an app).
  business: {
    name: process.env.BUSINESS_NAME?.trim() || null,
    contactEmail: process.env.CONTACT_EMAIL?.trim() || null,
  },
};

if (missing.length) {
  console.error(
    `\nMissing required environment variables: ${missing.join(', ')}\n` +
      'Copy server/.env.example to server/.env and fill it in (on Render, set them under Environment).\n',
  );
  process.exit(1);
}

if (env.sessionSecret.length < 32) {
  console.warn('SESSION_SECRET is shorter than 32 characters. Use a long random value.');
}
