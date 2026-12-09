import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { Overview } from '../api/types';
import { Alert, Badge, Button, Card, CardHeader, CampaignStatusBadge, EmptyState, ProgressBar, Spinner, Stat } from '../components/ui';
import { formatDateTime, formatNumber, formatPhone, percent } from '../lib/format';
import { useOrg } from '../org';

const QUALITY: Record<string, { tone: 'green' | 'amber' | 'red' | 'neutral'; label: string }> = {
  GREEN: { tone: 'green', label: 'High quality' },
  YELLOW: { tone: 'amber', label: 'Medium quality' },
  RED: { tone: 'red', label: 'Low quality' },
};

export function Dashboard() {
  const scope = useOrg();
  const overview = useQuery({
    queryKey: scope.key('overview'),
    queryFn: () => api<Overview>(scope.api('/overview')),
    refetchInterval: (q) => (q.state.data?.campaigns.some((c) => c.status === 'SENDING') ? 5_000 : 30_000),
  });

  // Keep the sidebar and switcher (from the organizations list) in step with what Meta just reported.
  const queryClient = useQueryClient();
  const live = overview.data?.account;
  const saved = scope.org.display;
  useEffect(() => {
    if (!live?.ok) return;
    if (
      live.displayPhoneNumber !== saved?.phoneNumber ||
      live.verifiedName !== saved?.verifiedName ||
      live.qualityRating !== saved?.qualityRating
    )
      void queryClient.invalidateQueries({ queryKey: ['orgs'] });
  }, [live, saved, queryClient]);

  if (overview.isPending)
    return (
      <div className="flex items-center gap-2 text-slate-400">
        <Spinner /> Loading…
      </div>
    );
  if (overview.isError) return <Alert tone="error">{errorMessage(overview.error)}</Alert>;

  const { account, usage, campaigns } = overview.data;
  const active = campaigns.filter((c) => c.status === 'SENDING' || c.status === 'PAUSED').length;
  const quality = account.ok && account.qualityRating ? QUALITY[account.qualityRating] : undefined;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">{scope.org.name}</h1>
          <p className="mt-1 text-sm text-slate-400">Campaigns and today's sending limit for this organization.</p>
        </div>
        <Link to={scope.to('/campaigns/new')}>
          <Button>New campaign</Button>
        </Link>
      </div>

      {!account.ok && (
        <Alert tone="error" title="Can't reach this organization's WhatsApp number" className="mb-6">
          {account.error}{' '}
          <Link to={scope.to('/settings')} className="underline underline-offset-2">
            Check the settings
          </Link>
        </Alert>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Sending number</p>
          {account.ok ? (
            <>
              <p className="mt-1 truncate text-lg font-semibold text-white">{account.verifiedName ?? '—'}</p>
              <div className="mt-0.5 flex items-center gap-2 text-sm text-slate-400">
                {formatPhone(account.displayPhoneNumber?.replace(/\D/g, ''))}
                {quality && <Badge tone={quality.tone}>{quality.label}</Badge>}
              </div>
            </>
          ) : (
            <p className="mt-1 text-lg font-semibold text-red-300">Not connected</p>
          )}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">People messaged · last 24 h</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-white">
            {formatNumber(usage.used)} <span className="text-base font-normal text-slate-500">/ {formatNumber(usage.cap)}</span>
          </p>
          <ProgressBar value={usage.used} max={usage.cap} className="mt-2" />
        </div>
        <Stat label="Active campaigns" value={active} hint={`${campaigns.length} total`} />
      </div>

      <Card>
        <CardHeader title="Campaigns" />
        {campaigns.length === 0 ? (
          <EmptyState title="No campaigns yet">
            <Link to={scope.to('/campaigns/new')} className="text-teal-300 hover:underline">
              Create your first campaign
            </Link>
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-400">
                <tr className="border-b border-slate-800">
                  <th className="px-5 py-3 font-medium">Campaign</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Recipients</th>
                  <th className="px-5 py-3 text-right font-medium">Delivered</th>
                  <th className="px-5 py-3 text-right font-medium">Read</th>
                  <th className="px-5 py-3 text-right font-medium">Failed</th>
                  <th className="px-5 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {campaigns.map((c) => {
                  const counts = c.counts;
                  const recipients = (counts?.total ?? 0) - (counts?.skipped ?? 0);
                  return (
                    <tr key={c._id} className="hover:bg-slate-800/40">
                      <td className="px-5 py-3">
                        <Link to={scope.to(`/campaigns/${c._id}`)} className="font-medium text-slate-100 hover:text-teal-300">
                          {c.name}
                        </Link>
                        <p className="text-xs text-slate-500">{c.template.name}</p>
                      </td>
                      <td className="px-5 py-3">
                        <CampaignStatusBadge status={c.status} />
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">{formatNumber(recipients)}</td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {formatNumber(counts?.delivered)} <span className="text-slate-500">({percent(counts?.delivered ?? 0, recipients)})</span>
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {formatNumber(counts?.read)} <span className="text-slate-500">({percent(counts?.read ?? 0, recipients)})</span>
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-red-300">{formatNumber(counts?.failed)}</td>
                      <td className="px-5 py-3 whitespace-nowrap text-slate-400">{formatDateTime(c.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
