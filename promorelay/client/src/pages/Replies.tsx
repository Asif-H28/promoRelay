import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Paged, Reply } from '../api/types';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, Spinner } from '../components/ui';
import { formatPhone, formatTime } from '../lib/format';
import { useOrg } from '../org';

export function Replies() {
  const scope = useOrg();
  const [page, setPage] = useState(1);
  const replies = useQuery({
    queryKey: scope.key('replies', page),
    queryFn: () => api<Paged<Reply>>(scope.api(`/replies?page=${page}`)),
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Replies"
        description="Messages customers send back to your WhatsApp number. Reply to interested customers within 24 hours: after that, WhatsApp only allows template messages."
      />
      <Card>
        {replies.isPending ? (
          <div className="flex items-center gap-2 p-5 text-slate-400">
            <Spinner className="size-4" /> Loading…
          </div>
        ) : replies.isError ? (
          <Alert tone="error" className="m-4">
            {errorMessage(replies.error)}
          </Alert>
        ) : replies.data.items.length === 0 ? (
          <EmptyState title="No replies yet">Replies appear here once Meta webhooks are connected.</EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-slate-800">
              {replies.data.items.map((r) => (
                <li key={r._id} className="flex gap-4 px-5 py-3">
                  <div className="w-44 shrink-0">
                    <p className="truncate font-medium text-slate-200">{r.name ?? 'Unknown'}</p>
                    <p className="font-mono text-xs text-slate-500">{r.from ? formatPhone(r.from) : 'number hidden'}</p>
                  </div>
                  <p className="min-w-0 flex-1 text-sm break-words whitespace-pre-wrap text-slate-300">{r.text}</p>
                  <div className="shrink-0 text-right">
                    <p className="text-xs whitespace-nowrap text-slate-500">{formatTime(r.receivedAt)}</p>
                    {r.action === 'opt_out' && <Badge tone="violet" className="mt-1">Opted out</Badge>}
                    {r.action === 'opt_in' && <Badge tone="green" className="mt-1">Opted back in</Badge>}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={replies.data.page} limit={replies.data.limit} total={replies.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
