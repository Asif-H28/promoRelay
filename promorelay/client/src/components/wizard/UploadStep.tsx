import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type DragEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Inspection } from '../../api/types';
import { formatNumber } from '../../lib/format';
import { useOrg } from '../../org';
import { Alert, Badge, Button, Card, CardHeader, cx, Spinner } from '../ui';

interface Props {
  file: File | null;
  inspection: Inspection | null;
  onInspected: (file: File, inspection: Inspection) => void;
  onNext: () => void;
}

export function UploadStep({ file, inspection, onInspected, onNext }: Props) {
  const scope = useOrg();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const inspect = useMutation({
    mutationFn: ({ file, phoneColumn }: { file: File; phoneColumn?: string }) => {
      const form = new FormData();
      form.append('file', file);
      if (phoneColumn) form.append('phoneColumn', phoneColumn);
      return api<Inspection>(scope.api('/campaigns/inspect'), { method: 'POST', form });
    },
    onSuccess: (data, vars) => onInspected(vars.file, data),
  });

  const choose = (f: File | null | undefined) => {
    if (f) inspect.mutate({ file: f });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files?.[0]);
  };

  const summary = inspection?.summary;
  const previewColumns = inspection?.headers.slice(0, 6) ?? [];

  return (
    <div className="space-y-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        className={cx(
          'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors',
          dragging ? 'border-teal-500 bg-teal-950/20' : 'border-slate-700 bg-slate-900/40 hover:border-slate-500',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx"
          className="hidden"
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {inspect.isPending ? (
          <div className="flex items-center gap-3 text-slate-300">
            <Spinner /> Reading the file and checking numbers…
          </div>
        ) : (
          <>
            <p className="text-base font-medium text-slate-100">{file ? 'Choose a different file' : 'Drop your customer list here'}</p>
            <p className="mt-1 text-sm text-slate-400">or click to browse · .csv or .xlsx · up to 10 MB</p>
            <p className="mt-3 text-xs text-slate-500">
              First row must be column names, e.g. <span className="font-mono">Name, Phone, Offer</span>. Numbers without a country code are treated as Indian.
            </p>
          </>
        )}
      </div>

      {inspect.isError && <Alert tone="error">{errorMessage(inspect.error)}</Alert>}

      {inspection && file && !inspect.isPending && (
        <Card>
          <CardHeader
            title={inspection.fileName}
            description={`${formatNumber(inspection.totalRows)} rows · ${inspection.headers.length} columns`}
          />
          <div className="space-y-5 p-5">
            <div className="max-w-sm">
              <label className="label" htmlFor="phone-column">
                Which column has the phone numbers?
              </label>
              <select
                id="phone-column"
                className="input"
                value={inspection.phoneColumn ?? ''}
                onChange={(e) => inspect.mutate({ file, phoneColumn: e.target.value })}
              >
                <option value="" disabled>
                  Choose a column…
                </option>
                {inspection.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            {summary ? (
              <div className="flex flex-wrap gap-2">
                <Badge tone="green" className="px-3 py-1 text-sm">
                  {formatNumber(summary.ready)} ready to send
                </Badge>
                <Badge tone={summary.duplicates ? 'amber' : 'neutral'} className="px-3 py-1 text-sm">
                  {formatNumber(summary.duplicates)} duplicates removed
                </Badge>
                <Badge tone={summary.optedOut ? 'violet' : 'neutral'} className="px-3 py-1 text-sm">
                  {formatNumber(summary.optedOut)} opted out
                </Badge>
                <Badge tone={summary.invalid ? 'red' : 'neutral'} className="px-3 py-1 text-sm">
                  {formatNumber(summary.invalid)} invalid numbers
                </Badge>
              </div>
            ) : (
              <Alert tone="warning">We couldn't spot a phone number column. Choose it above.</Alert>
            )}

            {inspection.sampleRows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      {previewColumns.map((h) => (
                        <th key={h} className={cx('px-3 py-2 font-medium', h === inspection.phoneColumn && 'text-teal-300')}>
                          {h}
                        </th>
                      ))}
                      {summary && <th className="px-3 py-2 font-medium">Will send to</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {inspection.sampleRows.slice(0, 5).map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="px-3 py-2 text-slate-500">{row.rowNumber}</td>
                        {previewColumns.map((h) => (
                          <td key={h} className="max-w-56 truncate px-3 py-2 text-slate-300">
                            {row.data[h]}
                          </td>
                        ))}
                        {summary && <td className="px-3 py-2 font-mono text-xs text-teal-300">+{row.phone}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {inspection.skippedSamples.length > 0 && (
              <details className="rounded-lg border border-slate-800 bg-slate-900/50 px-4 py-3 text-sm">
                <summary className="cursor-pointer text-slate-300">
                  See rows that will be skipped{' '}
                  {inspection.skippedSamples.length === 50 ? '(first 50)' : `(${inspection.skippedSamples.length})`}
                </summary>
                <ul className="mt-3 space-y-1 text-slate-400">
                  {inspection.skippedSamples.map((s) => (
                    <li key={s.rowNumber}>
                      Row {s.rowNumber}: <span className="font-mono text-slate-300">{s.value || '(empty)'}</span> — {s.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Card>
      )}

      <div className="flex justify-end">
        <Button onClick={onNext} disabled={!summary || summary.ready === 0 || inspect.isPending}>
          Next: choose template
        </Button>
      </div>
    </div>
  );
}
