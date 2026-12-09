import express, { Router } from 'express';
import { env } from '../config/env.js';
import { receiveWebhook } from '../services/webhookProcessor.js';

/** One address for every organization: https://<app>/webhooks/whatsapp */
export const webhookRouter = Router();

// Meta calls this once when the webhook is saved in a Meta app.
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
  try {
    const outcome = await receiveWebhook(raw, req.get('x-hub-signature-256'));
    if (outcome === 'unauthorized') {
      console.warn("[webhook] rejected a request whose signature doesn't match any organization's app secret");
      res.sendStatus(401);
    } else {
      res.sendStatus(outcome === 'invalid' ? 400 : 200);
    }
  } catch (err) {
    // A non-200 makes Meta retry later, so nothing is lost if the database blipped.
    console.error('[webhook] processing failed', err);
    res.sendStatus(500);
  }
});
