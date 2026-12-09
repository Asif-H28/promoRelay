import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { notFound } from '../lib/errors.js';
import { getOrg, type Org } from '../services/orgs.js';

/** Loads the organization named in /api/orgs/:orgId/... for the routes below it. */
export async function loadOrg(req: Request, res: Response, next: NextFunction): Promise<void> {
  const org = await getOrg(String(req.params.orgId ?? ''));
  if (!org) throw notFound('Organization not found');
  res.locals.org = org;
  next();
}

export function orgOf(res: Response): Org {
  return res.locals.org as Org;
}

/** What to paste into each client's Meta app (Use cases → Customize → Step 2 → Configure Webhooks). */
export function webhookInfo(req: Request) {
  const origin = `${req.protocol}://${req.get('host')}`;
  return { callbackUrl: `${origin}/webhooks/whatsapp`, verifyToken: env.meta.webhookVerifyToken, origin };
}
