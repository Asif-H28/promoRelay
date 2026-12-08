import { Router } from 'express';
import { env } from '../config/env.js';
import { Campaign } from '../models/Campaign.js';
import { countsByCampaign } from '../services/campaignStats.js';
import { getDailyUsage } from '../services/dailyLimit.js';
import { describeMetaError, getPhoneNumberInfo, MetaApiError, MetaNetworkError } from '../services/whatsapp.js';

export const overviewRouter = Router();

type AccountStatus =
  | { ok: true; displayPhoneNumber?: string; verifiedName?: string; qualityRating?: string }
  | { ok: false; error: string };

let accountCache: { at: number; ttl: number; value: AccountStatus } | null = null;

async function getAccountStatus(): Promise<AccountStatus> {
  if (accountCache && Date.now() - accountCache.at < accountCache.ttl) return accountCache.value;
  let value: AccountStatus;
  try {
    const info = await getPhoneNumberInfo();
    value = {
      ok: true,
      displayPhoneNumber: info.display_phone_number,
      verifiedName: info.verified_name,
      qualityRating: info.quality_rating,
    };
  } catch (err) {
    if (!(err instanceof MetaApiError || err instanceof MetaNetworkError)) throw err;
    value = { ok: false, error: describeMetaError(err) };
  }
  accountCache = { at: Date.now(), ttl: value.ok ? 5 * 60_000 : 30_000, value };
  return value;
}

overviewRouter.get('/config', (_req, res) => {
  res.json({
    dailyCap: env.dailyRecipientCap,
    maxPerSecond: env.maxMessagesPerSecond,
    costPerMessage: env.costPerMessage,
    currency: env.currency,
    defaultCountry: env.defaultCountry,
  });
});

overviewRouter.get('/usage', async (_req, res) => {
  res.json(await getDailyUsage());
});

overviewRouter.get('/overview', async (_req, res) => {
  const [account, usage, campaigns] = await Promise.all([
    getAccountStatus(),
    getDailyUsage(),
    Campaign.find().sort({ createdAt: -1 }).limit(50).select('-mapping -template.info').lean(),
  ]);
  const counts = await countsByCampaign(campaigns.map((c) => c._id));
  res.json({
    account,
    usage,
    campaigns: campaigns.map((c) => ({ ...c, counts: counts.get(String(c._id)) })),
  });
});
