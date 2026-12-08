import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

export const SESSION_COOKIE = 'pr_session';
const SESSION_DAYS = 7;

// Signing with the password as part of the key means changing APP_PASSWORD signs everyone out.
function sign(payload: string): string {
  return createHmac('sha256', `${env.sessionSecret}:${env.appPassword}`).update(payload).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function passwordMatches(input: string): boolean {
  return safeEqual(input, env.appPassword);
}

export function createSessionToken(): string {
  const payload = `v1.${Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000}`;
  return `${payload}.${sign(payload)}`;
}

export function isAuthenticated(req: Request): boolean {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string') return false;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  if (!safeEqual(token.slice(dot + 1), sign(payload))) return false;
  const expiresAt = Number(payload.split('.')[1]);
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (isAuthenticated(req)) return next();
  res.status(401).json({ error: 'Please sign in again.' });
}
