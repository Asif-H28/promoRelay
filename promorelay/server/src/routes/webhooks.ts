import express, { Router } from 'express';
import { env } from '../config/env.js';
import { processWebhook, verifySignature } from '../services/webhookProcessor.js';

export const webhookRouter = Router();

// Meta calls this once when you save the webhook URL in the dashboard.
webhookRouter.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === env.meta.webhookVerifyToken && typeof challenge === 'string') {
    res.status(200).type('text/plain').send(challenge);
    return;
  }
  res.sendStatus(403);
});

// The raw body is needed to check Meta's signature, so this route parses JSON itself.
webhookRouter.post('/', express.raw({ type: '*/*', limit: '5mb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifySignature(raw, req.get('x-hub-signature-256'))) {
    console.warn('[webhook] rejected a request with a missing or wrong signature (check META_APP_SECRET)');
    res.sendStatus(401);
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    res.sendStatus(400);
    return;
  }

  try {
    await processWebhook(payload);
    res.sendStatus(200);
  } catch (err) {
    // A non-200 makes Meta retry later, so nothing is lost if the database blipped.
    console.error('[webhook] processing failed', err);
    res.sendStatus(500);
  }
});
