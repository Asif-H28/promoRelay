/**
 * Turns Meta's template JSON into a simpler shape the UI can map columns onto,
 * and builds the `components` array for each send.
 */

export type ParameterFormat = 'POSITIONAL' | 'NAMED';
export type HeaderFormat = 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION';
export type FieldKind = 'text' | 'url_suffix' | 'coupon_code';

/** One value the user has to supply per message, e.g. body {{customer_name}}. */
export interface TemplateField {
  key: string; // "header:headline", "body:customer_name", "button:0"
  location: 'header' | 'body' | 'button';
  variable: string;
  buttonIndex?: number;
  kind: FieldKind;
  label: string;
  example?: string;
}

export interface TemplateButton {
  index: number;
  type: string;
  text: string;
  url?: string;
  phoneNumber?: string;
}

export interface TemplateInfo {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  parameterFormat: ParameterFormat;
  header: { format: HeaderFormat; text?: string; exampleUrl?: string };
  body: string;
  footer?: string;
  buttons: TemplateButton[];
  fields: TemplateField[];
  sendable: boolean;
  problem?: string;
}

export type FieldMapping =
  | { source: 'column'; column: string; fallback?: string }
  | { source: 'static'; value: string };

export type Mapping = Record<string, FieldMapping>;

export interface HeaderMediaInput {
  mediaId?: string;
  link?: string;
  filename?: string;
}

/* ---------- Meta's raw template shape (only what we read) ---------- */

interface NamedExample {
  param_name: string;
  example: string;
}

interface MetaComponent {
  type: string;
  format?: string;
  text?: string;
  example?: {
    header_text?: string[];
    header_text_named_params?: NamedExample[];
    header_handle?: string[];
    body_text?: string[][];
    body_text_named_params?: NamedExample[];
  };
  buttons?: Array<{
    type: string;
    text?: string;
    url?: string;
    phone_number?: string;
    example?: string[] | string;
  }>;
}

export interface MetaTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  parameter_format?: string;
  components?: MetaComponent[];
}

const VAR_PATTERN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const MEDIA_HEADERS = new Set<HeaderFormat>(['IMAGE', 'VIDEO', 'DOCUMENT']);
const KNOWN_COMPONENTS = new Set(['HEADER', 'BODY', 'FOOTER', 'BUTTONS']);
const NO_PARAM_BUTTONS = new Set(['QUICK_REPLY', 'PHONE_NUMBER', 'VOICE_CALL']);

export const MAX_BODY_LENGTH = 1024;
export const MAX_HEADER_TEXT_LENGTH = 60;

export function extractVariables(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.matchAll(VAR_PATTERN)) seen.add(match[1]);
  return [...seen];
}

function ordered(vars: string[], format: ParameterFormat): string[] {
  return format === 'POSITIONAL' ? [...vars].sort((a, b) => Number(a) - Number(b)) : vars;
}

function namedOrPositionalExample(
  variable: string,
  named?: NamedExample[],
  positional?: string[],
): string | undefined {
  const fromNamed = named?.find((n) => n.param_name === variable)?.example;
  if (fromNamed) return fromNamed;
  const index = Number(variable) - 1;
  return Number.isInteger(index) && index >= 0 ? positional?.[index] : undefined;
}

export function isMediaHeader(format: HeaderFormat): boolean {
  return MEDIA_HEADERS.has(format);
}

export function parseTemplate(raw: MetaTemplate): TemplateInfo {
  const components = raw.components ?? [];
  const header = components.find((c) => c.type === 'HEADER');
  const body = components.find((c) => c.type === 'BODY');
  const footer = components.find((c) => c.type === 'FOOTER');
  const rawButtons = components.find((c) => c.type === 'BUTTONS')?.buttons ?? [];

  const headerFormat = (header ? (header.format ?? 'TEXT').toUpperCase() : 'NONE') as HeaderFormat;
  const headerText = headerFormat === 'TEXT' ? (header?.text ?? '') : '';
  const bodyText = body?.text ?? '';

  const allVariables = extractVariables([headerText, bodyText].join(' '));
  const parameterFormat: ParameterFormat =
    raw.parameter_format === 'NAMED' || raw.parameter_format === 'POSITIONAL'
      ? raw.parameter_format
      : allVariables.every((v) => /^\d+$/.test(v))
        ? 'POSITIONAL'
        : 'NAMED';

  const problems: string[] = [];
  const fields: TemplateField[] = [];

  for (const variable of ordered(extractVariables(headerText), parameterFormat)) {
    fields.push({
      key: `header:${variable}`,
      location: 'header',
      variable,
      kind: 'text',
      label: `Header {{${variable}}}`,
      example: namedOrPositionalExample(
        variable,
        header?.example?.header_text_named_params,
        header?.example?.header_text,
      ),
    });
  }

  for (const variable of ordered(extractVariables(bodyText), parameterFormat)) {
    fields.push({
      key: `body:${variable}`,
      location: 'body',
      variable,
      kind: 'text',
      label: `{{${variable}}}`,
      example: namedOrPositionalExample(
        variable,
        body?.example?.body_text_named_params,
        body?.example?.body_text?.[0],
      ),
    });
  }

  const buttons: TemplateButton[] = rawButtons.map((b, index) => {
    const type = (b.type ?? '').toUpperCase();
    const text = b.text ?? type;
    const exampleValue = Array.isArray(b.example) ? b.example[0] : b.example;
    if (type === 'URL') {
      const urlVariables = extractVariables(b.url ?? '');
      if (urlVariables.length) {
        fields.push({
          key: `button:${index}`,
          location: 'button',
          variable: urlVariables[0],
          buttonIndex: index,
          kind: 'url_suffix',
          label: `End of the "${text}" link`,
          example: exampleValue,
        });
      }
    } else if (type === 'COPY_CODE') {
      fields.push({
        key: `button:${index}`,
        location: 'button',
        variable: 'coupon_code',
        buttonIndex: index,
        kind: 'coupon_code',
        label: 'Coupon code',
        example: exampleValue,
      });
    } else if (!NO_PARAM_BUTTONS.has(type)) {
      problems.push(`${type} buttons aren't supported yet`);
    }
    return { index, type, text, url: b.url, phoneNumber: b.phone_number };
  });

  if (headerFormat === 'LOCATION') problems.push("Location headers aren't supported yet");
  const unknown = components.filter((c) => !KNOWN_COMPONENTS.has(c.type));
  if (unknown.length) problems.push(`${unknown.map((c) => c.type).join(', ')} templates aren't supported yet`);
  if (raw.category === 'AUTHENTICATION') problems.push("Authentication (OTP) templates aren't supported");
  if (raw.status !== 'APPROVED') problems.unshift(`Status is ${raw.status}`);

  return {
    id: raw.id,
    name: raw.name,
    language: raw.language,
    category: raw.category,
    status: raw.status,
    parameterFormat,
    header: {
      format: headerFormat,
      text: headerFormat === 'TEXT' ? headerText : undefined,
      exampleUrl: isMediaHeader(headerFormat) ? header?.example?.header_handle?.[0] : undefined,
    },
    body: bodyText,
    footer: footer?.text,
    buttons,
    fields,
    sendable: problems.length === 0,
    problem: problems[0],
  };
}

/* ---------- Filling values ---------- */

/** WhatsApp rejects parameters with newlines, tabs or runs of spaces. */
export function cleanValue(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveField(mapping: FieldMapping | undefined, row: Record<string, string>): string {
  if (!mapping) return '';
  if (mapping.source === 'static') return cleanValue(mapping.value);
  return cleanValue(row[mapping.column]) || cleanValue(mapping.fallback);
}

export function fillText(text: string, location: 'header' | 'body', values: Record<string, string>): string {
  return text.replace(VAR_PATTERN, (_match, variable: string) => values[`${location}:${variable}`] || `{{${variable}}}`);
}

/** Returns a list of problems with the mapping; empty means it's usable. */
export function validateMapping(template: TemplateInfo, mapping: Mapping, headers: string[]): string[] {
  const errors: string[] = [];
  for (const field of template.fields) {
    const m = mapping[field.key];
    if (!m) errors.push(`Choose a value for ${field.label}`);
    else if (m.source === 'column' && !headers.includes(m.column))
      errors.push(`Column "${m.column}" for ${field.label} isn't in this file`);
    else if (m.source === 'static' && !cleanValue(m.value)) errors.push(`Type a value for ${field.label}`);
  }
  return errors;
}

export interface BuiltMessage {
  components: Record<string, unknown>[];
  missing: string[];
  tooLong?: string;
}

export function buildMessage(
  template: TemplateInfo,
  mapping: Mapping,
  row: Record<string, string>,
  media?: HeaderMediaInput,
): BuiltMessage {
  const values: Record<string, string> = {};
  const missing: string[] = [];
  for (const field of template.fields) {
    const value = resolveField(mapping[field.key], row);
    if (!value) missing.push(field.label);
    values[field.key] = value;
  }

  let tooLong: string | undefined;
  if (template.header.text && fillText(template.header.text, 'header', values).length > MAX_HEADER_TEXT_LENGTH)
    tooLong = `Header is longer than ${MAX_HEADER_TEXT_LENGTH} characters`;
  if (fillText(template.body, 'body', values).length > MAX_BODY_LENGTH)
    tooLong = `Message is longer than ${MAX_BODY_LENGTH} characters`;

  const named = template.parameterFormat === 'NAMED';
  const textParam = (field: TemplateField) =>
    named
      ? { type: 'text', parameter_name: field.variable, text: values[field.key] }
      : { type: 'text', text: values[field.key] };

  const components: Record<string, unknown>[] = [];

  const headerFields = template.fields.filter((f) => f.location === 'header');
  if (headerFields.length) components.push({ type: 'header', parameters: headerFields.map(textParam) });

  if (isMediaHeader(template.header.format)) {
    const kind = template.header.format.toLowerCase();
    const mediaObject: Record<string, string> = media?.mediaId ? { id: media.mediaId } : { link: media?.link ?? '' };
    if (kind === 'document' && media?.filename) mediaObject.filename = media.filename;
    components.push({ type: 'header', parameters: [{ type: kind, [kind]: mediaObject }] });
  }

  const bodyFields = template.fields.filter((f) => f.location === 'body');
  if (bodyFields.length) components.push({ type: 'body', parameters: bodyFields.map(textParam) });

  for (const field of template.fields.filter((f) => f.location === 'button')) {
    const index = String(field.buttonIndex);
    if (field.kind === 'url_suffix') {
      components.push({ type: 'button', sub_type: 'url', index, parameters: [{ type: 'text', text: values[field.key] }] });
    } else if (field.kind === 'coupon_code') {
      components.push({
        type: 'button',
        sub_type: 'copy_code',
        index,
        parameters: [{ type: 'coupon_code', coupon_code: values[field.key] }],
      });
    }
  }

  return { components, missing, tooLong };
}
