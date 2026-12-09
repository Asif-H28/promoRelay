import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { useTemplates } from '../../api/hooks';
import type { FieldMapping, HeaderFormat, HeaderMedia, Inspection, Mapping, TemplateField, TemplateInfo } from '../../api/types';
import { computeValues, isMappingComplete } from '../../lib/render';
import { useOrg } from '../../org';
import { WhatsAppPreview } from '../WhatsAppPreview';
import { Alert, Badge, Button, Card, CardHeader, cx, Spinner } from '../ui';

interface Props {
  inspection: Inspection;
  template: TemplateInfo | undefined;
  onTemplate: (template: TemplateInfo) => void;
  mapping: Mapping;
  onMapping: (mapping: Mapping) => void;
  headerMedia: HeaderMedia | null;
  onHeaderMedia: (media: HeaderMedia | null) => void;
  onBack: () => void;
  onNext: () => void;
}

const MEDIA_ACCEPT: Partial<Record<HeaderFormat, string>> = {
  IMAGE: 'image/jpeg,image/png',
  VIDEO: 'video/mp4,video/3gpp',
  DOCUMENT: 'application/pdf',
};

export function TemplateStep(props: Props) {
  const { inspection, template, mapping, headerMedia } = props;
  const scope = useOrg();
  const queryClient = useQueryClient();
  const templates = useTemplates();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await api<{ templates: TemplateInfo[] }>(scope.api('/templates?refresh=1'));
      queryClient.setQueryData(scope.key('templates'), fresh.templates);
    } finally {
      setRefreshing(false);
    }
  };

  const needsMedia = template && MEDIA_ACCEPT[template.header.format] !== undefined;
  const mediaReady = !needsMedia || Boolean(headerMedia?.mediaId || headerMedia?.link?.startsWith('https://'));
  const ready = template && isMappingComplete(template, mapping) && mediaReady;
  const sampleRow = inspection.sampleRows[0]?.data ?? {};

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <Card>
          <CardHeader
            title="Template"
            description="Only templates approved by Meta can be sent."
            actions={
              <Button variant="ghost" size="sm" onClick={refresh} loading={refreshing}>
                Refresh
              </Button>
            }
          />
          <div className="p-5">
            {templates.isPending ? (
              <div className="flex items-center gap-2 text-slate-400">
                <Spinner className="size-4" /> Loading templates from WhatsApp…
              </div>
            ) : templates.isError ? (
              <Alert tone="error" title="Couldn't load templates">
                {errorMessage(templates.error)}
              </Alert>
            ) : templates.data.length === 0 ? (
              <Alert tone="warning">No templates found in this WhatsApp Business Account.</Alert>
            ) : (
              <select
                className="input"
                value={template?.id ?? ''}
                onChange={(e) => {
                  const t = templates.data.find((x) => x.id === e.target.value);
                  if (t) props.onTemplate(t);
                }}
              >
                <option value="" disabled>
                  Choose a template…
                </option>
                {templates.data.map((t) => (
                  <option key={t.id} value={t.id} disabled={!t.sendable}>
                    {t.name} · {t.language} · {t.category.toLowerCase()}
                    {t.sendable ? '' : ` — ${t.problem}`}
                  </option>
                ))}
              </select>
            )}
            {template && (
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <Badge tone="green">{template.status}</Badge>
                <Badge>{template.category}</Badge>
                <Badge>{template.parameterFormat === 'NAMED' ? 'Named variables' : 'Numbered variables'}</Badge>
                {template.header.format !== 'NONE' && <Badge>{template.header.format.toLowerCase()} header</Badge>}
              </div>
            )}
          </div>
        </Card>

        {template && needsMedia && (
          <HeaderMediaPicker format={template.header.format} value={headerMedia} onChange={props.onHeaderMedia} />
        )}

        {template && template.fields.length > 0 && (
          <Card>
            <CardHeader title="Fill in the variables" description="Pick a column for each variable, or type text that is the same for everyone." />
            <div className="divide-y divide-slate-800">
              {template.fields.map((field) => (
                <FieldRow
                  key={field.key}
                  field={field}
                  headers={inspection.headers}
                  value={mapping[field.key]}
                  sample={sampleRow}
                  onChange={(m) => props.onMapping({ ...mapping, [field.key]: m })}
                />
              ))}
            </div>
          </Card>
        )}

        {template && template.fields.length === 0 && (
          <Alert tone="info">This template has no variables. Everyone gets the same message.</Alert>
        )}

        <div className="flex justify-between">
          <Button variant="secondary" onClick={props.onBack}>
            Back
          </Button>
          <Button onClick={props.onNext} disabled={!ready}>
            Next: preview & send
          </Button>
        </div>
      </div>

      <div className="lg:sticky lg:top-8 lg:self-start">
        <p className="mb-2 text-sm font-medium text-slate-400">Preview · row {inspection.sampleRows[0]?.rowNumber ?? '—'}</p>
        {template ? (
          <WhatsAppPreview
            template={template}
            values={computeValues(template, mapping, sampleRow)}
            mediaUrl={headerMedia?.previewUrl ?? headerMedia?.link}
            mediaName={headerMedia?.filename}
          />
        ) : (
          <div className="rounded-xl border border-dashed border-slate-700 px-6 py-16 text-center text-sm text-slate-500">
            Choose a template to see the message.
          </div>
        )}
      </div>
    </div>
  );
}

function FieldRow({
  field,
  headers,
  value,
  sample,
  onChange,
}: {
  field: TemplateField;
  headers: string[];
  value: FieldMapping | undefined;
  sample: Record<string, string>;
  onChange: (m: FieldMapping) => void;
}) {
  const selectValue = !value ? '' : value.source === 'static' ? '__static__' : value.column ? `col:${value.column}` : '';
  const sampleValue = value?.source === 'column' && value.column ? sample[value.column] : undefined;

  return (
    <div className="grid gap-3 px-5 py-4 sm:grid-cols-[180px_minmax(0,1fr)]">
      <div>
        <p className="font-mono text-sm text-teal-300">{field.kind === 'text' ? `{{${field.variable}}}` : field.label}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          {field.location === 'header' ? 'Header' : field.location === 'button' ? 'Button' : 'Message body'}
          {field.example ? ` · e.g. "${field.example}"` : ''}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <select
          className="input"
          value={selectValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__static__') onChange({ source: 'static', value: value?.source === 'static' ? value.value : (field.example ?? '') });
            else onChange({ source: 'column', column: v.slice(4), fallback: value?.source === 'column' ? value.fallback : '' });
          }}
        >
          <option value="" disabled>
            Choose a column…
          </option>
          {headers.map((h) => (
            <option key={h} value={`col:${h}`}>
              Column: {h}
            </option>
          ))}
          <option value="__static__">Same text for everyone…</option>
        </select>
        {value?.source === 'static' ? (
          <input
            className="input"
            value={value.value}
            placeholder="Text for every message"
            onChange={(e) => onChange({ source: 'static', value: e.target.value })}
          />
        ) : (
          <input
            className="input"
            value={value?.source === 'column' ? (value.fallback ?? '') : ''}
            placeholder="If the cell is empty, use… (optional)"
            disabled={!value || value.source !== 'column' || !value.column}
            onChange={(e) => value?.source === 'column' && onChange({ ...value, fallback: e.target.value })}
          />
        )}
        {sampleValue !== undefined && (
          <p className="text-xs text-slate-500 sm:col-span-2">
            First row: <span className="text-slate-300">{sampleValue || '(empty)'}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function HeaderMediaPicker({
  format,
  value,
  onChange,
}: {
  format: HeaderFormat;
  value: HeaderMedia | null;
  onChange: (media: HeaderMedia | null) => void;
}) {
  const kind = format.toLowerCase();
  const scope = useOrg();
  const [mode, setMode] = useState<'upload' | 'link'>(value?.link ? 'link' : 'upload');

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      form.append('format', format);
      return api<{ mediaId: string; filename: string }>(scope.api('/media'), { method: 'POST', form });
    },
    onSuccess: (res, file) => onChange({ mediaId: res.mediaId, filename: res.filename, previewUrl: URL.createObjectURL(file) }),
  });

  return (
    <Card>
      <CardHeader
        title={`Header ${kind}`}
        description={`Meta needs the ${kind} with every message. It isn't taken from the template automatically.`}
      />
      <div className="space-y-4 p-5">
        <div className="inline-flex rounded-lg border border-slate-700 p-0.5 text-sm">
          {(['upload', 'link'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cx('rounded-md px-3 py-1.5', mode === m ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200')}
            >
              {m === 'upload' ? 'Upload file' : 'Use a link'}
            </button>
          ))}
        </div>

        {mode === 'upload' ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700">
              {upload.isPending ? <Spinner className="size-4" /> : null}
              {value?.mediaId ? `Replace ${kind}` : `Choose ${kind}`}
              <input
                type="file"
                className="hidden"
                accept={MEDIA_ACCEPT[format]}
                disabled={upload.isPending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload.mutate(f);
                  e.target.value = '';
                }}
              />
            </label>
            {value?.mediaId && <span className="text-sm text-emerald-300">✓ Uploaded {value.filename}</span>}
            <p className="w-full text-xs text-slate-500">
              {format === 'IMAGE' ? 'JPG or PNG, up to 5 MB.' : format === 'VIDEO' ? 'MP4, up to 16 MB.' : 'PDF, up to 16 MB.'} Uploaded media
              stays usable for 30 days.
            </p>
          </div>
        ) : (
          <div>
            <input
              className="input"
              placeholder={`https://example.com/${kind === 'document' ? 'file.pdf' : kind === 'video' ? 'video.mp4' : 'banner.jpg'}`}
              value={value?.link ?? ''}
              onChange={(e) => onChange(e.target.value ? { link: e.target.value.trim() } : null)}
            />
            <p className="mt-1.5 text-xs text-slate-500">Must be a public https link that Meta can download.</p>
          </div>
        )}

        {upload.isError && <Alert tone="error">{errorMessage(upload.error)}</Alert>}
      </div>
    </Card>
  );
}
