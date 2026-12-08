/**
 * The send loop. It runs inside the web server process (no Redis needed):
 * every second it takes the next batch of QUEUED messages from MongoDB,
 * sends them to Meta at MAX_MESSAGES_PER_SECOND and records the result.
 * Because the queue lives in MongoDB, a restart simply resumes where it left off.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Campaign, type CampaignDoc } from '../models/Campaign.js';
import { CampaignMessage, STATUS_RANK, type CampaignMessageDoc } from '../models/CampaignMessage.js';
import { findOptedOut, markOptedOut } from './contacts.js';
import { getDailyUsage } from './dailyLimit.js';
import { applyParkedStatuses } from './statusUpdater.js';
import { classifyError, errorHint, sendTemplateMessage, type ErrorClass } from './whatsapp.js';

const MAX_ATTEMPTS = 4;
const FAILURE_STREAK_LIMIT = 25;
const IDLE_DELAY_MS = 2_000;
const WAITING_DELAY_MS = 30_000;

let stopping = false;
let loopPromise: Promise<void> | null = null;
const failureStreaks = new Map<string, number>();

export function startDispatcher(): void {
  if (loopPromise) return;
  stopping = false;
  loopPromise = runLoop();
}

/** Lets the batch in flight finish, then stops. */
export async function stopDispatcher(): Promise<void> {
  stopping = true;
  await loopPromise;
  loopPromise = null;
}

export function resetFailureStreak(campaignId: string): void {
  failureStreaks.delete(campaignId);
}

async function runLoop(): Promise<void> {
  await recoverInterrupted();
  console.log(`[dispatcher] running at up to ${env.maxMessagesPerSecond} messages/second`);
  while (!stopping) {
    const started = Date.now();
    let state: TickState = 'idle';
    try {
      state = await tick();
    } catch (err) {
      console.error('[dispatcher] tick failed', err);
    }
    const delay =
      state === 'busy' ? Math.max(0, 1000 - (Date.now() - started)) : state === 'waiting' ? WAITING_DELAY_MS : IDLE_DELAY_MS;
    // Sleep in short steps so shutdown isn't held up by a long wait.
    for (let waited = 0; waited < delay && !stopping; waited += 250) await sleep(Math.min(250, delay - waited));
  }
}

/** Messages caught mid-request by a crash or restart: Meta may or may not have them. */
async function recoverInterrupted(): Promise<void> {
  const result = await CampaignMessage.updateMany(
    { status: 'SENDING' },
    {
      $set: {
        status: 'FAILED',
        statusRank: STATUS_RANK.FAILED,
        failedAt: new Date(),
        errorCode: -1,
        errorTitle: 'Interrupted while sending',
        errorDetails: 'The server restarted during the request, so it is unknown whether WhatsApp received it.',
      },
    },
  );
  if (result.modifiedCount) console.warn(`[dispatcher] marked ${result.modifiedCount} interrupted message(s) as failed`);
}

type TickState = 'busy' | 'idle' | 'waiting';

async function tick(): Promise<TickState> {
  const campaign = await Campaign.findOne({ status: 'SENDING' }).sort({ createdAt: 1 }).lean();
  if (!campaign) return 'idle';
  const now = new Date();

  const usage = await getDailyUsage();
  if (usage.remaining <= 0) {
    const when = usage.nextSlotAt
      ? ` around ${usage.nextSlotAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST`
      : '';
    const reason = `Daily limit of ${usage.cap} people reached. Sending continues automatically${when}.`;
    if (campaign.waitingReason !== reason) await Campaign.updateOne({ _id: campaign._id }, { $set: { waitingReason: reason } });
    return 'waiting';
  }
  if (campaign.waitingReason) await Campaign.updateOne({ _id: campaign._id }, { $unset: { waitingReason: 1 } });

  const batch = await CampaignMessage.find({
    campaignId: campaign._id,
    status: 'QUEUED',
    nextAttemptAt: { $lte: now },
  })
    .sort({ rowNumber: 1 })
    .limit(Math.min(env.maxMessagesPerSecond, usage.remaining))
    .lean();

  if (!batch.length) {
    const pending = await CampaignMessage.exists({ campaignId: campaign._id, status: { $in: ['QUEUED', 'SENDING'] } });
    if (!pending) {
      await Campaign.updateOne(
        { _id: campaign._id, status: 'SENDING' },
        { $set: { status: 'COMPLETED', completedAt: now }, $unset: { waitingReason: 1 } },
      );
      failureStreaks.delete(String(campaign._id));
      console.log(`[dispatcher] campaign "${campaign.name}" completed`);
    }
    return 'idle'; // only retries are left, waiting for their time
  }

  // Someone may have opted out since the campaign was created.
  const optedOut = await findOptedOut(batch.map((m) => m.phone));
  const toSend = batch.filter((m) => !optedOut.has(m.phone));
  const skipped = batch.filter((m) => optedOut.has(m.phone));
  if (skipped.length) {
    await CampaignMessage.updateMany(
      { _id: { $in: skipped.map((m) => m._id) } },
      { $set: { status: 'SKIPPED', statusRank: STATUS_RANK.SKIPPED, skipCategory: 'opted_out', skipReason: 'Opted out before sending' } },
    );
  }
  if (!toSend.length) return 'busy';

  await CampaignMessage.updateMany(
    { _id: { $in: toSend.map((m) => m._id) }, status: 'QUEUED' },
    { $set: { status: 'SENDING', statusRank: STATUS_RANK.SENDING } },
  );

  const outcomes = await Promise.all(toSend.map((message) => sendOne(campaign, message)));

  const stop = outcomes.find((o): o is ErrorClass => typeof o === 'object' && o.kind === 'campaign');
  if (stop) {
    await pauseCampaign(campaign._id, stopReason(stop));
    return 'busy';
  }

  const key = String(campaign._id);
  const accepted = outcomes.filter((o) => o === 'accepted').length;
  const failed = outcomes.filter((o) => typeof o === 'object' && o.kind === 'recipient');
  if (accepted > 0) failureStreaks.delete(key);
  else if (failed.length) {
    const streak = (failureStreaks.get(key) ?? 0) + failed.length;
    failureStreaks.set(key, streak);
    if (streak >= FAILURE_STREAK_LIMIT) {
      const last = failed[failed.length - 1] as ErrorClass;
      await pauseCampaign(
        campaign._id,
        `${streak} messages in a row failed (latest: ${stopReason(last)}). Check the failed messages before resuming.`,
      );
      failureStreaks.delete(key);
    }
  }
  return 'busy';
}

function stopReason(error: ErrorClass): string {
  const hint = errorHint(error.code);
  const title = error.code ? `${error.title} (code ${error.code})` : error.title;
  return hint ? `${title}. ${hint}` : title;
}

async function pauseCampaign(campaignId: Types.ObjectId, reason: string): Promise<void> {
  await Campaign.updateOne({ _id: campaignId, status: 'SENDING' }, { $set: { status: 'PAUSED', pauseReason: reason } });
  console.warn(`[dispatcher] paused campaign ${campaignId}: ${reason}`);
}

async function sendOne(
  campaign: Pick<CampaignDoc, 'template'>,
  message: CampaignMessageDoc,
): Promise<'accepted' | 'retrying' | ErrorClass> {
  try {
    const res = await sendTemplateMessage(
      message.phone,
      { name: campaign.template.name, language: campaign.template.language },
      message.components ?? [],
    );
    const wamid = res.messages?.[0]?.id;
    await CampaignMessage.updateOne(
      { _id: message._id },
      {
        $set: { status: 'ACCEPTED', statusRank: STATUS_RANK.ACCEPTED, wamid, acceptedAt: new Date() },
        $unset: { errorCode: 1, errorTitle: 1, errorDetails: 1 },
        $inc: { attempts: 1 },
      },
    );
    if (wamid) await applyParkedStatuses(wamid);
    return 'accepted';
  } catch (err) {
    const error = classifyError(err);
    const attempts = message.attempts + 1;
    const errorFields = { errorCode: error.code, errorTitle: error.title, errorDetails: error.details };

    if (error.kind === 'campaign') {
      // Put it back; it will go out when the campaign is resumed.
      await CampaignMessage.updateOne(
        { _id: message._id },
        { $set: { status: 'QUEUED', statusRank: STATUS_RANK.QUEUED, ...errorFields } },
      );
      return error;
    }

    if (error.kind === 'retry' && attempts < MAX_ATTEMPTS) {
      const delay = Math.min(error.retryAfterMs * 2 ** (attempts - 1), 10 * 60_000);
      await CampaignMessage.updateOne(
        { _id: message._id },
        {
          $set: { status: 'QUEUED', statusRank: STATUS_RANK.QUEUED, nextAttemptAt: new Date(Date.now() + delay), ...errorFields },
          $inc: { attempts: 1 },
        },
      );
      return 'retrying';
    }

    await CampaignMessage.updateOne(
      { _id: message._id },
      {
        $set: { status: 'FAILED', statusRank: STATUS_RANK.FAILED, failedAt: new Date(), ...errorFields },
        $inc: { attempts: 1 },
      },
    );
    if (error.code === 131050) await markOptedOut({ phone: message.phone }, 'meta');
    return { ...error, kind: 'recipient' };
  }
}
