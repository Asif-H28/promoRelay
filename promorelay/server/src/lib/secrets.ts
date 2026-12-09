import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Encrypts organization secrets (access tokens, app secrets) before they go into MongoDB,
 * so a leaked database dump or backup doesn't hand out working WhatsApp credentials.
 *
 * The key is derived from SESSION_SECRET. Changing SESSION_SECRET makes saved secrets unreadable:
 * each organization then shows an error until its token and app secret are entered again.
 */
const VERSION = 'v1';
let cachedKey: Buffer | null = null;

function key(): Buffer {
  cachedKey ??= Buffer.from(hkdfSync('sha256', env.sessionSecret, 'promorelay', 'organization-secrets', 32));
  return cachedKey;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`;
}

export class SecretUnreadableError extends Error {
  constructor() {
    super("A saved token or app secret can't be read (SESSION_SECRET may have changed). Enter them again in the organization's settings.");
    this.name = 'SecretUnreadableError';
  }
}

export function decryptSecret(stored: string): string {
  const [version, payload] = stored.split(':', 2);
  if (version !== VERSION || !payload) throw new SecretUnreadableError();
  try {
    const buf = Buffer.from(payload, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw new SecretUnreadableError();
  }
}
