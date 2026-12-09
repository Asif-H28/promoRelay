import { Link } from 'react-router';
import { errorMessage } from '../api/client';
import { useOrganizations } from '../api/hooks';
import { displayNumber } from '../components/OrgSetup';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { formatNumber } from '../lib/format';

export function Organizations() {
  const orgs = useOrganizations();

  return (
    <>
      <PageHeader
        title="Organizations"
        description="Each organization is one business: its own WhatsApp number, templates, campaigns, replies and opt-out list."
        actions={
          <Link to="/organizations/new">
            <Button>Create organization</Button>
          </Link>
        }
      />
      {orgs.isPending ? (
        <div className="flex items-center gap-2 text-slate-400">
          <Spinner /> Loading…
        </div>
      ) : orgs.isError ? (
        <Alert tone="error">{errorMessage(orgs.error)}</Alert>
      ) : orgs.data.length === 0 ? (
        <Card>
          <EmptyState title="No organizations yet">
            <Link to="/organizations/new" className="text-teal-300 hover:underline">
              Connect the first business
            </Link>
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {orgs.data.map((o) => (
            <Card key={o._id} className="flex flex-col">
              <div className="flex-1 px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link to={`/o/${o.slug}`} className="block truncate text-lg font-semibold text-white hover:text-teal-300">
                      {o.name}
                    </Link>
                    <p className="truncate text-sm text-slate-400">
                      {o.display?.verifiedName ?? 'WhatsApp number'} · {displayNumber(o.display?.phoneNumber)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    {o.sendingCampaigns ? <Badge tone="teal">{formatNumber(o.sendingCampaigns)} sending</Badge> : null}
                    {o.pausedCampaigns ? <Badge tone="amber">{formatNumber(o.pausedCampaigns)} paused</Badge> : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {!o.credentialsOk && <Badge tone="red">Token needs re-entering</Badge>}
                  {!o.subscribedAt && <Badge tone="amber">App not linked</Badge>}
                  <Badge>Limit {formatNumber(o.dailyCap)}/day</Badge>
                </div>
              </div>
              <div className="flex gap-2 border-t border-slate-800 px-5 py-3">
                <Link to={`/o/${o.slug}`}>
                  <Button size="sm">Open</Button>
                </Link>
                <Link to={`/o/${o.slug}/settings`}>
                  <Button size="sm" variant="secondary">
                    Settings
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
