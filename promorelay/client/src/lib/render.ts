import type { FieldMapping, Mapping, TemplateField, TemplateInfo } from '../api/types';

// Mirrors server/src/lib/template.ts so the preview matches what is sent.

const VAR_PATTERN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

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

export function computeValues(template: TemplateInfo, mapping: Mapping, row: Record<string, string>): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of template.fields) values[field.key] = resolveField(mapping[field.key], row);
  return values;
}

/** Unfilled variables stay as {{name}} so the preview can highlight them. */
export function fillText(text: string, location: 'header' | 'body', values: Record<string, string>): string {
  return text.replace(VAR_PATTERN, (_m, variable: string) => values[`${location}:${variable}`] || `{{${variable}}}`);
}

export function missingFields(template: TemplateInfo, values: Record<string, string>): TemplateField[] {
  return template.fields.filter((f) => !values[f.key]);
}

export function isMappingComplete(template: TemplateInfo, mapping: Mapping): boolean {
  return template.fields.every((f) => {
    const m = mapping[f.key];
    if (!m) return false;
    return m.source === 'column' ? Boolean(m.column) : Boolean(cleanValue(m.value));
  });
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Pre-fills the mapping by matching variable names to column names, e.g. customer_name -> "Customer Name". */
export function autoMap(template: TemplateInfo, headers: string[], phoneColumn: string | null): Mapping {
  const candidates = headers.filter((h) => h !== phoneColumn);
  const mapping: Mapping = {};
  for (const field of template.fields) {
    const v = normalize(field.variable);
    const exact = candidates.find((h) => normalize(h) === v);
    const partial = /^\d+$/.test(v)
      ? undefined
      : candidates.find((h) => {
          const n = normalize(h);
          return n.length >= 3 && (n.includes(v) || v.includes(n));
        });
    const column = exact ?? partial;
    mapping[field.key] = column
      ? { source: 'column', column, fallback: /name/i.test(field.variable) ? 'there' : '' }
      : { source: 'column', column: '' };
  }
  return mapping;
}

export function buttonUrl(template: TemplateInfo, index: number, values: Record<string, string>): string | undefined {
  const button = template.buttons.find((b) => b.index === index);
  if (!button?.url) return undefined;
  const value = values[`button:${index}`];
  return button.url.replace(VAR_PATTERN, (m) => value || m);
}
