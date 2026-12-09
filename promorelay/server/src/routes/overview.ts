import { Router } from 'express';
import { env } from '../config/env.js';
import { Campaign } from '../models/Campaign.js';
import { countsByCampaign } from '../services/campaignStats.js';
import { getDailyUsage } from '../services/dailyLimit.js';
import { rememberDisplay, type Org } from '../services/orgs.js';
import { describeMetaError, getPhoneNumberInfo, MetaApiError, MetaNetworkError } from '../services/whatsapp.js';
import { orgOf } from './orgScope.js';

export const overviewRouter = Router();

type AccountStatus =
  | { ok: true; displayPhoneNumber?: string; verifiedName?: string; qualityRating?: string }
  | { ok: false; error: string };

const accountCache = new Map<string, { at: number; ttl: number; value: AccountStatus }>();

async function getAccountStatus(org: Org): Promise<AccountStatus> {
  const cached = accountCache.get(org.key);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.value;
  let value: AccountStatus;
  if (!org.conn) {
    value = { ok: false, error: org.credentialsError ?? 'No WhatsApp credentials saved.' };
  } else {
    try {
      const info = await getPhoneNumberInfo(org.conn);
      value = {
        ok: true,
        displayPhoneNumber: info.display_phone_number,
        verifiedName: info.verified_name,
        qualityRating: info.quality_rating,
      };
      await rememberDisplay(org.id, info);
    } catch (err) {
      if (!(err instanceof MetaApiError || err instanceof MetaNetworkError)) throw err;
      value = { ok: false, error: describeMetaError(err) };
    }
  }
  accountCache.set(org.key, { at: Date.now(), ttl: value.ok ? 5 * 60_000 : 30_000, value });
  return value;
}

export function forgetAccountStatus(orgKey: string): void {
  accountCache.delete(orgKey);
}

overviewRouter.get('/config', (_req, res) => {
  res.json({
    dailyCap: orgOf(res).dailyCap,
    maxPerSecond: env.maxMessagesPerSecond,
    costPerMessage: env.costPerMessage,
    currency: env.currency,
    defaultCountry: env.defaultCountry,
  });
});

overviewRouter.get('/usage', async (_req, res) => {
  res.json(await getDailyUsage(orgOf(res)));
});

overviewRouter.get('/overview', async (_req, res) => {
  const org = orgOf(res);
  const [account, usage, campaigns] = await Promise.all([
    getAccountStatus(org),
    getDailyUsage(org),
    Campaign.find({ orgId: org.id }).sort({ createdAt: -1 }).limit(50).select('-mapping -template.info').lean(),
  ]);
  const counts = await countsByCampaign(campaigns.map((c) => c._id));
  res.json({
    account,
    usage,
    campaigns: campaigns.map((c) => ({ ...c, counts: counts.get(String(c._id)) })),
  });
});
