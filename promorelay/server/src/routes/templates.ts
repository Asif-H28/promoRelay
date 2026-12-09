import { Router } from 'express';
import { env } from '../config/env.js';
import { badRequest } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { buildMessage, isMediaHeader, validateMapping, type HeaderMediaInput, type Mapping } from '../lib/template.js';
import { mediaUpload } from '../lib/uploads.js';
import { findSendableTemplate, parseHeaderMedia, parseMapping, requireHeaderMedia } from '../services/campaignInput.js';
import { connectionOf } from '../services/orgs.js';
import { getTemplates, sendTemplateMessage, uploadMedia } from '../services/whatsapp.js';
import { orgOf } from './orgScope.js';

export const templatesRouter = Router();

templatesRouter.get('/templates', async (req, res) => {
  const templates = await getTemplates(connectionOf(orgOf(res)), req.query.refresh === '1');
  res.json({ templates });
});

const MEDIA_TYPES: Record<string, string[]> = {
  IMAGE: ['image/jpeg', 'image/png'],
  VIDEO: ['video/mp4', 'video/3gpp'],
  DOCUMENT: ['application/pdf'],
};

templatesRouter.post('/media', mediaUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload.');
  const format = String(req.body?.format ?? '').toUpperCase();
  const allowed = MEDIA_TYPES[format];
  if (allowed && !allowed.includes(req.file.mimetype))
    throw badRequest(`This template needs a ${format.toLowerCase()} file (${allowed.join(', ')}).`);
  const mediaId = await uploadMedia(connectionOf(orgOf(res)), req.file.buffer, req.file.mimetype, req.file.originalname);
  res.json({ mediaId, filename: req.file.originalname, mimeType: req.file.mimetype });
});

/** Sends one message right away, to check the template and mapping before a real campaign. */
templatesRouter.post('/send-test', async (req, res) => {
  const body = req.body ?? {};
  const to = normalizePhone(body.to, env.defaultCountry);
  if (!to.ok) throw badRequest(`Test number: ${to.reason}`);

  const conn = connectionOf(orgOf(res));
  const template = await findSendableTemplate(conn, body.templateId);
  const mapping: Mapping = parseMapping(body.mapping);
  const headerMedia: HeaderMediaInput | undefined = parseHeaderMedia(body.headerMedia);
  if (isMediaHeader(template.header.format)) requireHeaderMedia(template, headerMedia);

  const row: Record<string, string> =
    body.row && typeof body.row === 'object' ? Object.fromEntries(Object.entries(body.row).map(([k, v]) => [k, String(v ?? '')])) : {};
  const errors = validateMapping(template, mapping, Object.keys(row));
  if (errors.length) throw badRequest(errors[0]);

  const built = buildMessage(template, mapping, row, headerMedia);
  if (built.missing.length) throw badRequest(`This row has no value for ${built.missing.join(', ')}.`);
  if (built.tooLong) throw badRequest(built.tooLong);

  const result = await sendTemplateMessage(conn, to.phone, { name: template.name, language: template.language }, built.components);
  res.json({ ok: true, to: to.phone, wamid: result.messages?.[0]?.id });
});
