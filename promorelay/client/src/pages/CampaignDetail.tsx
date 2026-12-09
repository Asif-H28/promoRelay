import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { CampaignDetail as Detail, MessageRow, Paged } from '../api/types';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  CampaignStatusBadge,
  cx,
  EmptyState,
  MessageStatusBadge,
  Pagination,
  ProgressBar,
  Spinner,
  Stat,
} from '../components/ui';
import { WhatsAppPreview } from '../components/WhatsAppPreview';
import { useOrg } from '../org';
import { formatDateTime, formatNumber, formatPhone, formatTime, percent } from '../lib/format';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending', statuses: ['QUEUED', 'SENDING'] },
  { key: 'accepted', label: 'Accepted', statuses: ['ACCEPTED'] },
  { key: 'sent', label: 'Sent', statuses: ['SENT'] },
  { key: 'delivered', label: 'Delivered', statuses: ['DELIVERED'] },
  { key: 'read', label: 'Read', statuses: ['READ'] },
  { key: 'failed', label: 'Failed', statuses: ['FAILED'] },
  { key: 'skipped', label: 'Skipped', statuses: ['SKIPPED'] },
] as const;

const SKIP_LABELS: Record<string, string> = {
  invalid: 'Invalid number',
  duplicate: 'Duplicate',
  opted_out: 'Opted out',
  missing_value: 'Missing value',
  too_long: 'Too long',
  cancelled: 'Cancelled',
};

function lastUpdate(m: MessageRow): string | undefined {
  return m.readAt ?? m.deliveredAt ?? m.sentAt ?? m.failedAt ?? m.acceptedAt ?? (m.status === 'QUEUED' ? undefined : m.updatedAt);
}

export function CampaignDetail() {
  const { id } = useParams();
  const scope = useOrg();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const campaign = useQuery({
    queryKey: scope.key('campaign', id),
    queryFn: () => api<Detail>(scope.api(`/campaigns/${id}`)),
    // Live while sending; statuses keep arriving for a while after, so keep refreshing slowly.
    refetchInterval: (q) => (q.state.data?.status === 'SENDING' ? 3_000 : 15_000),
  });

  const messages = useQuery({
    queryKey: scope.key('campaign-messages', id, filter, page),
    queryFn: () => api<Paged<MessageRow>>(scope.api(`/campaigns/${id}/messages?status=${filter}&page=${page}&limit=50`)),
    refetchInterval: campaign.data?.status === 'SENDING' ? 3_000 : 15_000,
    placeholderData: (prev) => prev,
  });

  const action = useMutation({
    mutationFn: (verb: 'pause' | 'resume' | 'cancel') => api(scope.api(`/campaigns/${id}/${verb}`), { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: scope.key('campaign', id) });
      queryClient.invalidateQueries({ queryKey: scope.key('campaign-messages', id) });
      queryClient.invalidateQueries({ queryKey: scope.key('overview') });
      queryClient.invalidateQueries({ queryKey: ['orgs'] });
    },
  });
  const [confirmCancel, setConfirmCancel] = useState(false);

  if (campaign.isPending)
    return (
      <div className="flex items-center gap-2 text-slate-400">
        <Spinner /> Loading campaign…
      </div>
    );
  if (campaign.isError) return <Alert tone="error">{errorMessage(campaign.error)}</Alert>;

  const c = campaign.data;
  const counts = c.counts ?? { total: 0, skipped: 0, pending: 0, accepted: 0, sent: 0, delivered: 0, read: 0, failed: 0, byStatus: {} };
  const recipients = counts.total - counts.skipped;
  const processed = recipients - counts.pending;
  const filterCount = (statuses?: readonly string[]) =>
    statuses ? statuses.reduce((sum, s) => sum + (counts.byStatus[s as keyof typeof counts.byStatus] ?? 0), 0) : counts.total;

  return (
    <>
      <div className="mb-6">
        <Link to={scope.to()} className="text-sm text-slate-400 hover:text-slate-200">
          ← Dashboard
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-white">{c.name}</h1>
              <CampaignStatusBadge status={c.status} />
            </div>
            <p className="mt-1 text-sm text-slate-400">
              {c.template.name} · {c.template.language} · {c.fileName} · created {formatDateTime(c.createdAt)}
              {c.completedAt ? ` · finished ${formatDateTime(c.completedAt)}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.status === 'SENDING' && (
              <Button variant="secondary" onClick={() => action.mutate('pause')} loading={action.isPending && action.variables === 'pause'}>
                Pause
              </Button>
            )}
            {c.status === 'PAUSED' && (
              <Button onClick={() => action.mutate('resume')} loading={action.isPending && action.variables === 'resume'}>
                Resume
              </Button>
            )}
            {(c.status === 'SENDING' || c.status === 'PAUSED') &&
              (confirmCancel ? (
                <>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setConfirmCancel(false);
                      action.mutate('cancel');
                    }}
                  >
                    Yes, stop for good
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                    Keep it
                  </Button>
                </>
              ) : (
                <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
                  Cancel campaign
                </Button>
              ))}
            <a href={`/api${scope.api(`/campaigns/${id}/export`)}`}>
              <Button variant="secondary">Download report</Button>
            </a>
          </div>
        </div>
      </div>

      {action.isError && <Alert tone="error" className="mb-4">{errorMessage(action.error)}</Alert>}
      {c.status === 'PAUSED' && c.pauseReason && (
        <Alert tone="warning" title="Sending is paused" className="mb-4">
          {c.pauseReason}
        </Alert>
      )}
      {c.status === 'SENDING' && c.waitingReason && (
        <Alert tone="info" title="Waiting for the daily limit" className="mb-4">
          {c.waitingReason}
        </Alert>
      )}

      <Card className="mb-6 px-5 py-4">
        <div className="mb-2 flex justify-between text-sm">
          <span className="text-slate-300">
            {formatNumber(processed)} of {formatNumber(recipients)} processed
          </span>
          <span className="text-slate-400">{percent(processed, recipients)}</span>
        </div>
        <ProgressBar value={processed} max={recipients} />
      </Card>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Recipients" value={formatNumber(recipients)} hint={`${formatNumber(counts.pending)} still to send`} />
        <Stat label="Accepted by Meta" value={formatNumber(counts.accepted)} hint={percent(counts.accepted, recipients)} />
        <Stat label="Delivered" value={formatNumber(counts.delivered)} hint={percent(counts.delivered, recipients)} tone="teal" />
        <Stat label="Read" value={formatNumber(counts.read)} hint={percent(counts.read, recipients)} tone="teal" />
        <Stat label="Failed" value={formatNumber(counts.failed)} hint={percent(counts.failed, recipients)} tone={counts.failed ? 'red' : undefined} />
        <Stat label="Skipped" value={formatNumber(counts.skipped)} hint="not sent" tone={counts.skipped ? 'amber' : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0">
          <div className="flex flex-wrap gap-1 border-b border-slate-800 px-3 py-2">
            {FILTERS.map((f) => {
              const n = filterCount('statuses' in f ? f.statuses : undefined);
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => {
                    setFilter(f.key);
                    setPage(1);
                  }}
                  className={cx(
                    'rounded-md px-2.5 py-1.5 text-sm',
                    filter === f.key ? 'bg-slate-700 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200',
                  )}
                >
                  {f.label} <span className="text-xs text-slate-500">{formatNumber(n)}</span>
                </button>
              );
            })}
          </div>
          {messages.isError ? (
            <Alert tone="error" className="m-4">
              {errorMessage(messages.error)}
            </Alert>
          ) : !messages.data ? (
            <div className="flex items-center gap-2 p-5 text-slate-400">
              <Spinner className="size-4" /> Loading…
            </div>
          ) : messages.data.items.length === 0 ? (
            <EmptyState title="Nothing here" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-slate-400">
                    <tr className="border-b border-slate-800">
                      <th className="px-4 py-2.5 font-medium">Row</th>
                      <th className="px-4 py-2.5 font-medium">Phone</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 font-medium">Details</th>
                      <th className="px-4 py-2.5 font-medium">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {messages.data.items.map((m) => (
                      <tr key={m._id}>
                        <td className="px-4 py-2.5 text-slate-500">{m.rowNumber}</td>
                        <td className="px-4 py-2.5 font-mono text-xs whitespace-nowrap text-slate-300">{formatPhone(m.phone)}</td>
                        <td className="px-4 py-2.5">
                          <MessageStatusBadge status={m.status} />
                        </td>
                        <td className="max-w-md px-4 py-2.5 text-slate-400">
                          {m.status === 'SKIPPED' ? (
                            m.skipReason
                          ) : m.errorTitle ? (
                            <span className={m.status === 'FAILED' ? 'text-red-300' : 'text-amber-300'} title={m.errorDetails}>
                              {m.status === 'QUEUED' ? `Retrying: ${m.errorTitle}` : m.errorTitle}
                              {m.errorCode && m.errorCode > 0 && !m.errorTitle.includes(String(m.errorCode)) ? ` (${m.errorCode})` : ''}
                              {m.errorDetails && <span className="block text-xs text-slate-500">{m.errorDetails}</span>}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{formatTime(lastUpdate(m))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={messages.data.page} limit={messages.data.limit} total={messages.data.total} onPage={setPage} />
            </>
          )}
        </Card>

        <div className="space-y-6">
          {c.failureReasons.length > 0 && (
            <Card>
              <CardHeader title="Why messages failed" />
              <ul className="divide-y divide-slate-800 text-sm">
                {c.failureReasons.map((r) => (
                  <li key={`${r.code}-${r.title}`} className="flex justify-between gap-3 px-5 py-2.5">
                    <span className="text-slate-300">
                      {r.title ?? 'Unknown error'}
                      {r.code && r.code > 0 ? <span className="text-slate-500"> · {r.code}</span> : null}
                    </span>
                    <span className="tabular-nums text-red-300">{formatNumber(r.count)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {c.skipReasons.length > 0 && (
            <Card>
              <CardHeader title="Why rows were skipped" />
              <ul className="divide-y divide-slate-800 text-sm">
                {c.skipReasons.map((r) => (
                  <li key={r.category} className="flex justify-between px-5 py-2.5">
                    <span className="text-slate-300">{SKIP_LABELS[r.category] ?? r.category}</span>
                    <span className="tabular-nums text-amber-300">{formatNumber(r.count)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {c.template.info && (
            <div>
              <p className="mb-2 text-sm font-medium text-slate-400">Template</p>
              <WhatsAppPreview template={c.template.info} values={{}} mediaUrl={c.headerMedia?.link} mediaName={c.headerMedia?.filename} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
