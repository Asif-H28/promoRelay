import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createSessionToken, isAuthenticated, passwordMatches, SESSION_COOKIE, sessionCookieOptions } from '../lib/auth.js';
import { HttpError } from '../lib/errors.js';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' },
});

authRouter.get('/session', (req, res) => {
  res.json({ authenticated: isAuthenticated(req) });
});

authRouter.post('/login', loginLimiter, (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password || !passwordMatches(password)) throw new HttpError(401, 'Wrong password.');
  res.cookie(SESSION_COOKIE, createSessionToken(), sessionCookieOptions());
  res.json({ authenticated: true });
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  res.json({ authenticated: false });
});
