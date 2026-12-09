import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { Router, type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { requireAuth } from './lib/auth.js';
import { HttpError } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { campaignsRouter } from './routes/campaigns.js';
import { contactsRouter } from './routes/contacts.js';
import { orgSettingsRouter, orgsRouter } from './routes/orgs.js';
import { loadOrg } from './routes/orgScope.js';
import { overviewRouter } from './routes/overview.js';
import { privacyPage } from './routes/privacy.js';
import { templatesRouter } from './routes/templates.js';
import { webhookRouter } from './routes/webhooks.js';
import { SecretUnreadableError } from './lib/secrets.js';
import { FileParseError } from './services/fileParser.js';
import { describeMetaError, MetaApiError, MetaNetworkError } from './services/whatsapp.js';

// Same relative location from src/ (dev) and dist/ (production).
const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...err.extra });
  } else if (err instanceof FileParseError || err instanceof SecretUnreadableError) {
    res.status(400).json({ error: err.message });
  } else if (err instanceof multer.MulterError) {
    res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : err.message });
  } else if (err instanceof MetaApiError || err instanceof MetaNetworkError) {
    res.status(502).json({ error: describeMetaError(err), metaCode: err instanceof MetaApiError ? err.code : undefined });
  } else if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'The request body is not valid JSON.' });
  } else {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  }
};

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // Render terminates HTTPS in front of the app
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Template previews show images from Meta's CDN or a link you paste.
          'img-src': ["'self'", 'data:', 'blob:', 'https:'],
          'media-src': ["'self'", 'blob:', 'https:'],
        },
      },
    }),
  );

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  // Public: Meta needs a privacy policy URL before an app can be published.
  app.get('/privacy', privacyPage);
  app.get('/privacy/:slug', privacyPage);

  app.use('/webhooks/whatsapp', webhookRouter);

  const api = Router();
  api.use(express.json({ limit: '1mb' }));
  api.use(cookieParser());
  api.use(authRouter);
  api.use(requireAuth);

  // Everything about sending lives under one organization: /api/orgs/:orgId/...
  const scoped = Router({ mergeParams: true });
  scoped.use(loadOrg);
  scoped.use(orgSettingsRouter);
  scoped.use(overviewRouter);
  scoped.use(templatesRouter);
  scoped.use('/campaigns', campaignsRouter);
  scoped.use(contactsRouter);

  api.use('/orgs', orgsRouter);
  api.use('/orgs/:orgId', scoped);
  api.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use('/api', api);

  if (existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    // Single-page app: every other GET returns index.html and React Router takes over.
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/webhooks')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
