import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { campaignPayload, useConfig, useUsage } from '../../api/hooks';
import type { DryRunResult, HeaderMedia, Inspection, Mapping, TemplateInfo } from '../../api/types';
import { formatDateTime, formatMoney, formatNumber, formatPhone } from '../../lib/format';
import { computeValues, missingFields } from '../../lib/render';
import { useOrg } from '../../org';
import { WhatsAppPreview } from '../WhatsAppPreview';
import { Alert, Button, Card, CardHeader, Spinner } from '../ui';

interface Props {
  file: File;
  inspection: Inspection;
  template: TemplateInfo;
  mapping: Mapping;
  headerMedia: HeaderMedia | null;
  onBack: () => void;
}

const SKIP_LABELS: Record<string, string> = {
  invalid: 'invalid numbers',
  duplicate: 'duplicates',
  opted_out: 'opted out',
  missing_value: 'missing a value',
  too_long: 'message too long',
};

const TEST_NUMBER_KEY = 'promorelay:testNumber';

export function ReviewStep({ file, inspection, template, mapping, headerMedia, onBack }: Props) {
  const navigate = useNavigate();
  const scope = useOrg();
  const queryClient = useQueryClient();
  const config = useConfig();
  const usage = useUsage();

  const [rowIndex, setRowIndex] = useState(0);
  const [name, setName] = useState(() => `${template.name} · ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`);
  const [consent, setConsent] = useState(false);
  const [testNumber, setTestNumber] = useState(() => localStorage.getItem(TEST_NUMBER_KEY) ?? '');

  const rows = inspection.sampleRows;
  const row = rows[Math.min(rowIndex, rows.length - 1)];
  const values = computeValues(template, mapping, row?.data ?? {});
  const missing = missingFields(template, values);

  const formFor = (extra: { name?: string; dryRun?: boolean }) => {
    const form = new FormData();
    form.append('file', file);
    form.append('payload', JSON.stringify(campaignPayload({ template, inspection, mapping, headerMedia, ...extra })));
    return form;
  };

  const dryRun = useQuery({
    queryKey: scope.key('dry-run', file.name, file.size, file.lastModified, inspection.phoneColumn, template.id, mapping, headerMedia?.mediaId, headerMedia?.link),
    queryFn: () => api<DryRunResult>(scope.api('/campaigns'), { method: 'POST', form: formFor({ dryRun: true }) }),
    staleTime: Infinity,
  });

  const sendTest = useMutation({
    mutationFn: () => {
      localStorage.setItem(TEST_NUMBER_KEY, testNumber);
      const payload = campaignPayload({ template, inspection, mapping, headerMedia });
      return api<{ to: string }>(scope.api('/send-test'), { method: 'POST', json: { ...payload, row: row?.data ?? {}, to: testNumber } });
    },
  });

  const launch = useMutation({
    mutationFn: () => api<{ id: string }>(scope.api('/campaigns'), { method: 'POST', form: formFor({ name }) }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: scope.key('overview') });
      queryClient.invalidateQueries({ queryKey: ['orgs'] });
      navigate(scope.to(`/campaigns/${res.id}`));
    },
  });

  const queued = dryRun.data?.queued ?? 0;
  const remaining = usage.data?.remaining;
  const overLimit = remaining !== undefined && queued > remaining;
  const cost = config.data?.costPerMessage ? queued * config.data.costPerMessage : null;
  const skippedEntries = Object.entries(dryRun.data?.skipped ?? {}).filter(([, n]) => n);

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-slate-300">
            Row {row?.rowNumber} · <span className="font-mono text-teal-300">{formatPhone(row?.phone)}</span>
          </span>
          <div className="flex gap-1">
            <Button variant="secondary" size="sm" disabled={rowIndex === 0} onClick={() => setRowIndex((i) => i - 1)} aria-label="Previous row">
              ‹
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={rowIndex >= rows.length - 1}
              onClick={() => setRowIndex((i) => i + 1)}
              aria-label="Next row"
            >
              ›
            </Button>
          </div>
        </div>
        <WhatsAppPreview template={template} values={values} mediaUrl={headerMedia?.previewUrl ?? headerMedia?.link} mediaName={headerMedia?.filename} />
        {missing.length > 0 && (
          <Alert tone="warning">
            This row has no value for {missing.map((f) => f.label).join(', ')}, so it will be skipped. Add a fallback in the previous step to include it.
          </Alert>
        )}
        <p className="text-xs text-slate-500">Showing the first {rows.length} sendable rows of the file.</p>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader title="Send a test first" description="Sends this exact message (the row shown on the left) to your own WhatsApp." />
          <div className="space-y-3 p-5">
            <div className="flex gap-2">
              <input
                className="input"
                placeholder="Your WhatsApp number, e.g. 98765 43210"
                value={testNumber}
                onChange={(e) => setTestNumber(e.target.value)}
              />
              <Button variant="secondary" onClick={() => sendTest.mutate()} loading={sendTest.isPending} disabled={!testNumber.trim() || missing.length > 0}>
                Send test
              </Button>
            </div>
            {sendTest.isSuccess && <Alert tone="success">Sent to {formatPhone(sendTest.data.to)}. Check WhatsApp on that phone.</Alert>}
            {sendTest.isError && <Alert tone="error" title="Meta rejected the test">{errorMessage(sendTest.error)}</Alert>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Launch" />
          <div className="space-y-5 p-5">
            {dryRun.isPending ? (
              <div className="flex items-center gap-2 text-sm text-slate-400">
                <Spinner className="size-4" /> Checking every row…
              </div>
            ) : dryRun.isError ? (
              <Alert tone="error">{errorMessage(dryRun.error)}</Alert>
            ) : (
              <div className="space-y-2 text-sm">
                <p className="text-base text-slate-100">
                  <span className="font-semibold text-teal-300">{formatNumber(queued)}</span> people will get this message.
                </p>
                {skippedEntries.length > 0 && (
                  <p className="text-slate-400">
                    Skipping {skippedEntries.map(([k, n]) => `${formatNumber(n)} ${SKIP_LABELS[k] ?? k}`).join(', ')}.
                  </p>
                )}
                {usage.data && (
                  <p className="text-slate-400">
                    Daily limit: {formatNumber(usage.data.used)} of {formatNumber(usage.data.cap)} used in the last 24 hours.
                  </p>
                )}
                {overLimit && (
                  <Alert tone="warning">
                    Only {formatNumber(remaining)} can go out now. The rest will send automatically as the 24-hour window frees up
                    {usage.data?.nextSlotAt ? ` (from about ${formatDateTime(usage.data.nextSlotAt)})` : ''}. Keep the app awake for that to happen
                    on the free plan.
                  </Alert>
                )}
                {cost !== null && config.data && (
                  <p className="text-slate-400">
                    Estimated cost: <span className="text-slate-200">{formatMoney(cost, config.data.currency)}</span> (charged by Meta per delivered{' '}
                    {template.category.toLowerCase()} message).
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="label" htmlFor="campaign-name">
                Campaign name
              </label>
              <input id="campaign-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>

            <label className="flex items-start gap-3 text-sm text-slate-300">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-teal-600"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>Everyone on this list agreed to receive WhatsApp messages from my business.</span>
            </label>

            {launch.isError && <Alert tone="error">{errorMessage(launch.error)}</Alert>}

            <div className="flex justify-between">
              <Button variant="secondary" onClick={onBack}>
                Back
              </Button>
              <Button onClick={() => launch.mutate()} loading={launch.isPending} disabled={!consent || !name.trim() || !queued || dryRun.isPending}>
                Send to {formatNumber(queued)} {queued === 1 ? 'person' : 'people'}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
