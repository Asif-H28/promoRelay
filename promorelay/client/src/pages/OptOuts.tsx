import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { ContactRow, Paged } from '../api/types';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, PageHeader, Pagination, Spinner } from '../components/ui';
import { formatDateTime, formatNumber, formatPhone } from '../lib/format';
import { useOrg } from '../org';

const SOURCE_LABELS: Record<string, string> = {
  reply: 'Replied STOP',
  meta: 'Blocked marketing in WhatsApp',
  manual: 'Added by you',
};

export function OptOuts() {
  const scope = useOrg();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [numbers, setNumbers] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const list = useQuery({
    queryKey: scope.key('opt-outs', search, page),
    queryFn: () => api<Paged<ContactRow>>(scope.api(`/opt-outs?q=${encodeURIComponent(search)}&page=${page}`)),
    placeholderData: keepPreviousData,
  });

  const add = useMutation({
    mutationFn: () => api<{ added: number; invalid: string[] }>(scope.api('/opt-outs'), { method: 'POST', json: { numbers } }),
    onSuccess: () => {
      setNumbers('');
      queryClient.invalidateQueries({ queryKey: scope.key('opt-outs') });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(scope.api(`/opt-outs/${id}`), { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmId(null);
      queryClient.invalidateQueries({ queryKey: scope.key('opt-outs') });
    },
  });

  return (
    <>
      <PageHeader
        title="Opt-outs"
        description="These people are never messaged. Replies like STOP or UNSUBSCRIBE, and people who block your marketing in WhatsApp, are added automatically."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0">
          <div className="border-b border-slate-800 px-5 py-3">
            <input
              className="input max-w-xs"
              placeholder="Search number or name"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          {list.isPending ? (
            <div className="flex items-center gap-2 p-5 text-slate-400">
              <Spinner className="size-4" /> Loading…
            </div>
          ) : list.isError ? (
            <Alert tone="error" className="m-4">
              {errorMessage(list.error)}
            </Alert>
          ) : list.data.items.length === 0 ? (
            <EmptyState title={search ? 'No matches' : 'No one has opted out'} />
          ) : (
            <>
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className="px-5 py-2.5 font-medium">Number</th>
                    <th className="px-5 py-2.5 font-medium">How</th>
                    <th className="px-5 py-2.5 font-medium">When</th>
                    <th className="px-5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {list.data.items.map((c) => (
                    <tr key={c._id}>
                      <td className="px-5 py-2.5">
                        <span className="font-mono text-xs text-slate-200">{c.phone ? formatPhone(c.phone) : `username user ${c.bsuid?.slice(0, 10)}…`}</span>
                        {c.name && <span className="ml-2 text-slate-400">{c.name}</span>}
                      </td>
                      <td className="px-5 py-2.5">
                        <Badge>{SOURCE_LABELS[c.optOutSource ?? ''] ?? '—'}</Badge>
                      </td>
                      <td className="px-5 py-2.5 whitespace-nowrap text-slate-400">{formatDateTime(c.optedOutAt)}</td>
                      <td className="px-5 py-2.5 text-right">
                        {confirmId === c._id ? (
                          <span className="inline-flex gap-1">
                            <Button size="sm" variant="danger" onClick={() => remove.mutate(c._id)} loading={remove.isPending}>
                              Allow messages again
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                              Keep
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(c._id)}>
                            Remove
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={list.data.page} limit={list.data.limit} total={list.data.total} onPage={setPage} />
            </>
          )}
        </Card>

        <Card className="self-start">
          <CardHeader title="Add numbers" description="One per line, or separated by commas." />
          <div className="space-y-3 p-5">
            <textarea
              className="input min-h-32 font-mono"
              placeholder={'98765 43210\n+91 91234 56789'}
              value={numbers}
              onChange={(e) => setNumbers(e.target.value)}
            />
            <Button onClick={() => add.mutate()} loading={add.isPending} disabled={!numbers.trim()} className="w-full">
              Add to opt-out list
            </Button>
            {add.isSuccess && (
              <Alert tone={add.data.invalid.length ? 'warning' : 'success'}>
                Added {formatNumber(add.data.added)}.
                {add.data.invalid.length > 0 && ` Couldn't read: ${add.data.invalid.slice(0, 10).join(', ')}${add.data.invalid.length > 10 ? '…' : ''}`}
              </Alert>
            )}
            {add.isError && <Alert tone="error">{errorMessage(add.error)}</Alert>}
          </div>
        </Card>
      </div>
    </>
  );
}
