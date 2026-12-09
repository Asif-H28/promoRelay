import { Router, type Request, type Response } from 'express';
import { isValidObjectId, Types } from 'mongoose';
import { badRequest, notFound } from '../lib/errors.js';
import { buildMessage, validateMapping } from '../lib/template.js';
import { spreadsheetUpload } from '../lib/uploads.js';
import { Campaign } from '../models/Campaign.js';
import { CampaignMessage, STATUS_RANK, type CampaignMessageDoc, type SkipCategory } from '../models/CampaignMessage.js';
import { findSendableTemplate, parseHeaderMedia, parseMapping, requireHeaderMedia } from '../services/campaignInput.js';
import { breakdowns, countsByCampaign } from '../services/campaignStats.js';
import { resetFailureStreak, wakeDispatcher } from '../services/dispatcher.js';
import { parseSpreadsheet } from '../services/fileParser.js';
import { connectionOf } from '../services/orgs.js';
import { classifyRows, guessPhoneColumn } from '../services/recipients.js';
import { orgOf } from './orgScope.js';

export const campaignsRouter = Router();

/** The campaign id from the URL, checked to belong to the organization in the URL. */
async function campaignId(req: Request, res: Response): Promise<Types.ObjectId> {
  const id = String(req.params.id);
  if (!isValidObjectId(id)) throw notFound('Campaign not found');
  const _id = new Types.ObjectId(id);
  if (!(await Campaign.exists({ _id, orgId: orgOf(res).id }))) throw notFound('Campaign not found');
  return _id;
}

/* ---------- Step 1: read the spreadsheet and check the numbers ---------- */

campaignsRouter.post('/inspect', spreadsheetUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a .csv or .xlsx file.');
  const sheet = await parseSpreadsheet(req.file.buffer, req.file.originalname);

  const requested = typeof req.body?.phoneColumn === 'string' ? req.body.phoneColumn : '';
  const phoneColumn = sheet.headers.includes(requested) ? requested : guessPhoneColumn(sheet.headers, sheet.rows);

  if (!phoneColumn) {
    return res.json({
      fileName: req.file.originalname,
      headers: sheet.headers,
      totalRows: sheet.rows.length,
      phoneColumn: null,
      summary: null,
      sampleRows: sheet.rows.slice(0, 10).map((r) => ({ rowNumber: r.rowNumber, data: r.data, phone: '' })),
      skippedSamples: [],
    });
  }

  const { rows, summary } = await classifyRows(orgOf(res).id, sheet.rows, phoneColumn);
  res.json({
    fileName: req.file.originalname,
    headers: sheet.headers,
    totalRows: sheet.rows.length,
    phoneColumn,
    summary,
    sampleRows: rows
      .filter((r) => !r.skip)
      .slice(0, 10)
      .map((r) => ({ rowNumber: r.rowNumber, data: r.data, phone: r.phone })),
    skippedSamples: rows
      .filter((r) => r.skip)
      .slice(0, 50)
      .map((r) => ({ rowNumber: r.rowNumber, value: r.rawPhone, reason: r.skip!.reason, category: r.skip!.category })),
  });
});

/* ---------- Step 3: create (or dry-run) the campaign ---------- */

campaignsRouter.post('/', spreadsheetUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Attach the spreadsheet.');
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(String(req.body?.payload ?? ''));
  } catch {
    throw badRequest('Campaign details are missing or not valid JSON.');
  }

  const dryRun = payload.dryRun === true;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!dryRun && !name) throw badRequest('Give the campaign a name.');

  const org = orgOf(res);
  const template = await findSendableTemplate(connectionOf(org), payload.templateId);
  const mapping = parseMapping(payload.mapping);
  const headerMedia = parseHeaderMedia(payload.headerMedia);
  requireHeaderMedia(template, headerMedia);

  const sheet = await parseSpreadsheet(req.file.buffer, req.file.originalname);
  const phoneColumn = typeof payload.phoneColumn === 'string' ? payload.phoneColumn : '';
  if (!sheet.headers.includes(phoneColumn)) throw badRequest('Choose which column has the phone numbers.');
  const mappingErrors = validateMapping(template, mapping, sheet.headers);
  if (mappingErrors.length) throw badRequest(mappingErrors[0], { errors: mappingErrors });

  const { rows } = await classifyRows(org.id, sheet.rows, phoneColumn);
  const prepared = rows.map((row) => {
    if (row.skip) return { row, skip: row.skip };
    const built = buildMessage(template, mapping, row.data, headerMedia);
    if (built.missing.length)
      return { row, skip: { category: 'missing_value' as SkipCategory, reason: `No value for ${built.missing.join(', ')}` } };
    if (built.tooLong) return { row, skip: { category: 'too_long' as SkipCategory, reason: built.tooLong } };
    return { row, components: built.components };
  });

  const queued = prepared.filter((p) => p.components).length;
  const skipped: Partial<Record<SkipCategory, number>> = {};
  for (const p of prepared) if (p.skip) skipped[p.skip.category] = (skipped[p.skip.category] ?? 0) + 1;

  if (dryRun) return res.json({ dryRun: true, rows: rows.length, queued, skipped });
  if (!queued) throw badRequest('No one in this file can be messaged. Check the skipped rows.');

  // Insert the messages before the campaign so the sender never sees a campaign without its messages.
  const id = new Types.ObjectId();
  const docs: Partial<CampaignMessageDoc>[] = prepared.map(({ row, skip, components }) => ({
    orgId: org.id,
    campaignId: id,
    rowNumber: row.rowNumber,
    phone: row.phone ?? (row.rawPhone || '(empty)'),
    status: components ? 'QUEUED' : 'SKIPPED',
    statusRank: components ? STATUS_RANK.QUEUED : STATUS_RANK.SKIPPED,
    components,
    skipCategory: skip?.category,
    skipReason: skip?.reason,
  }));

  try {
    for (let i = 0; i < docs.length; i += 1000) {
      await CampaignMessage.insertMany(docs.slice(i, i + 1000), { ordered: false });
    }
    await Campaign.create({
      _id: id,
      orgId: org.id,
      name,
      status: 'SENDING',
      template: {
        metaId: template.id,
        name: template.name,
        language: template.language,
        category: template.category,
        info: template,
      },
      headerMedia,
      mapping,
      fileName: req.file.originalname,
      phoneColumn,
      totals: { rows: rows.length, queued, skipped: rows.length - queued },
    });
  } catch (err) {
    await CampaignMessage.deleteMany({ campaignId: id });
    throw err;
  }

  wakeDispatcher(org.key);
  res.status(201).json({ id, queued, skipped });
});

/* ---------- Reading ---------- */

campaignsRouter.get('/:id', async (req, res) => {
  const id = await campaignId(req, res);
  const campaign = await Campaign.findById(id).select('-mapping').lean();
  if (!campaign) throw notFound('Campaign not found');
  const [counts, extra] = await Promise.all([countsByCampaign([id]), breakdowns(id)]);
  res.json({ ...campaign, counts: counts.get(String(id)), ...extra });
});

const FILTERS: Record<string, Record<string, unknown>> = {
  all: {},
  pending: { status: { $in: ['QUEUED', 'SENDING'] } },
  accepted: { status: 'ACCEPTED' },
  sent: { status: 'SENT' },
  delivered: { status: 'DELIVERED' },
  read: { status: 'READ' },
  failed: { status: 'FAILED' },
  skipped: { status: 'SKIPPED' },
};

campaignsRouter.get('/:id/messages', async (req, res) => {
  const id = await campaignId(req, res);
  const filter = FILTERS[String(req.query.status ?? 'all')] ?? {};
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const query = { campaignId: id, ...filter };
  const [items, total] = await Promise.all([
    CampaignMessage.find(query)
      .sort({ rowNumber: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select('-components -campaignId')
      .lean(),
    CampaignMessage.countDocuments(query),
  ]);
  res.json({ items, total, page, limit });
});

function csvCell(value: unknown): string {
  const text = value instanceof Date ? value.toISOString() : String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

campaignsRouter.get('/:id/export', async (req, res) => {
  const id = await campaignId(req, res);
  const campaign = await Campaign.findById(id).select('name').lean();
  if (!campaign) throw notFound('Campaign not found');

  const safeName = campaign.name.replace(/[^\w-]+/g, '_').slice(0, 60) || 'campaign';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-report.csv"`);
  const columns = ['Row', 'Phone', 'Status', 'Error code', 'Error', 'Error details', 'Skip reason', 'Accepted at', 'Sent at', 'Delivered at', 'Read at', 'Failed at', 'Message id'];
  res.write(`﻿${columns.join(',')}\n`);
  const cursor = CampaignMessage.find({ campaignId: id }).sort({ rowNumber: 1 }).select('-components').lean().cursor();
  for await (const m of cursor) {
    const line = [m.rowNumber, m.phone, m.status, m.errorCode, m.errorTitle, m.errorDetails, m.skipReason, m.acceptedAt, m.sentAt, m.deliveredAt, m.readAt, m.failedAt, m.wamid];
    res.write(`${line.map(csvCell).join(',')}\n`);
  }
  res.end();
});

/* ---------- Controls ---------- */

campaignsRouter.post('/:id/pause', async (req, res) => {
  const result = await Campaign.updateOne(
    { _id: await campaignId(req, res), status: 'SENDING' },
    { $set: { status: 'PAUSED', pauseReason: 'Paused by you.' }, $unset: { waitingReason: 1 } },
  );
  if (!result.modifiedCount) throw badRequest('Only a campaign that is sending can be paused.');
  res.json({ ok: true });
});

campaignsRouter.post('/:id/resume', async (req, res) => {
  const id = await campaignId(req, res);
  const result = await Campaign.updateOne({ _id: id, status: 'PAUSED' }, { $set: { status: 'SENDING' }, $unset: { pauseReason: 1 } });
  if (!result.modifiedCount) throw badRequest('Only a paused campaign can be resumed.');
  resetFailureStreak(String(id));
  wakeDispatcher(orgOf(res).key);
  res.json({ ok: true });
});

campaignsRouter.post('/:id/cancel', async (req, res) => {
  const id = await campaignId(req, res);
  const result = await Campaign.updateOne(
    { _id: id, status: { $in: ['SENDING', 'PAUSED'] } },
    { $set: { status: 'CANCELLED', completedAt: new Date() }, $unset: { waitingReason: 1 } },
  );
  if (!result.modifiedCount) throw badRequest('This campaign has already finished.');
  await CampaignMessage.updateMany(
    { campaignId: id, status: 'QUEUED' },
    { $set: { status: 'SKIPPED', statusRank: STATUS_RANK.SKIPPED, skipCategory: 'cancelled', skipReason: 'Campaign cancelled' } },
  );
  res.json({ ok: true });
});
