import { badRequest } from '../lib/errors.js';
import { isMediaHeader, type FieldMapping, type HeaderMediaInput, type Mapping, type TemplateInfo } from '../lib/template.js';
import { getTemplates, type MetaConnection } from './whatsapp.js';

/** Looks the template up fresh from Meta so a paused or rejected template can't be used. */
export async function findSendableTemplate(conn: MetaConnection, templateId: unknown): Promise<TemplateInfo> {
  if (typeof templateId !== 'string' || !templateId) throw badRequest('Choose a template.');
  const templates = await getTemplates(conn, true);
  const template = templates.find((t) => t.id === templateId);
  if (!template) throw badRequest('That template no longer exists in your WhatsApp account.');
  if (!template.sendable) throw badRequest(`Template "${template.name}" can't be used: ${template.problem}.`);
  return template;
}

export function parseMapping(raw: unknown): Mapping {
  if (!raw || typeof raw !== 'object') return {};
  const mapping: Mapping = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const v = value as Partial<FieldMapping> & { column?: unknown; fallback?: unknown; value?: unknown };
    if (v?.source === 'column' && typeof v.column === 'string') {
      mapping[key] = { source: 'column', column: v.column, fallback: typeof v.fallback === 'string' ? v.fallback : undefined };
    } else if (v?.source === 'static' && typeof v.value === 'string') {
      mapping[key] = { source: 'static', value: v.value };
    }
  }
  return mapping;
}

export function parseHeaderMedia(raw: unknown): HeaderMediaInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const media: HeaderMediaInput = {};
  if (typeof r.mediaId === 'string' && r.mediaId) media.mediaId = r.mediaId;
  if (typeof r.link === 'string' && r.link) media.link = r.link.trim();
  if (typeof r.filename === 'string' && r.filename) media.filename = r.filename;
  return media.mediaId || media.link ? media : undefined;
}

export function requireHeaderMedia(template: TemplateInfo, media: HeaderMediaInput | undefined): void {
  if (!isMediaHeader(template.header.format)) return;
  const kind = template.header.format.toLowerCase();
  if (!media) throw badRequest(`This template has a ${kind} header. Upload the ${kind} or paste a link to it.`);
  if (!media.mediaId && media.link && !/^https:\/\//i.test(media.link))
    throw badRequest(`The ${kind} link must start with https://`);
}
