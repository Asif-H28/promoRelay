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

export const env = {
  isProduction: process.env.NODE_ENV === 'production',
  port: positiveNumber('PORT', 5000),
  mongoUri: required('MONGODB_URI'),
  appPassword: required('APP_PASSWORD'),
  sessionSecret: required('SESSION_SECRET'),
  meta: {
    // Overridable only so tests can point at a fake Graph API.
    apiBaseUrl: optional('META_API_BASE_URL', 'https://graph.facebook.com').replace(/\/+$/, ''),
    graphVersion: optional('META_GRAPH_VERSION', 'v25.0'),
    wabaId: required('META_WABA_ID'),
    phoneNumberId: required('META_PHONE_NUMBER_ID'),
    accessToken: required('META_ACCESS_TOKEN'),
    appSecret: required('META_APP_SECRET'),
    webhookVerifyToken: required('META_WEBHOOK_VERIFY_TOKEN'),
  },
  dailyRecipientCap: Math.floor(positiveNumber('DAILY_UNIQUE_RECIPIENT_CAP', 250)),
  maxMessagesPerSecond: Math.min(Math.floor(positiveNumber('MAX_MESSAGES_PER_SECOND', 20)), 80),
  defaultCountry: optional('DEFAULT_COUNTRY', 'IN').toUpperCase() as CountryCode,
  costPerMessage: costRaw && Number.isFinite(Number(costRaw)) ? Number(costRaw) : null,
  currency: optional('CURRENCY', 'INR'),
  // Shown on the public /privacy page (Meta requires a privacy policy URL to publish the app).
  business: {
    name: optional('BUSINESS_NAME', 'PromoRelay'),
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
