import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { ConnectionCheck, Organization, OrgSettings } from '../api/types';
import { ConnectionResult, CredentialFields, SetupSteps, type CredentialValues } from '../components/OrgSetup';
import { Alert, Button, Card, CardHeader, PageHeader, Spinner } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { LAST_ORG_KEY, useOrg } from '../org';

interface SaveResult {
  organization: Organization;
  check: ConnectionCheck | null;
  linkError: string | null;
}

function formFrom(org: Organization) {
  return {
    name: org.name,
    dailyCap: String(org.dailyCap),
    businessName: org.businessName ?? '',
    contactEmail: org.contactEmail ?? '',
    creds: { wabaId: org.wabaId, phoneNumberId: org.phoneNumberId, accessToken: '', appSecret: '' } as CredentialValues,
  };
}

export function OrganizationSettings() {
  const scope = useOrg();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const settings = useQuery({ queryKey: scope.key('settings'), queryFn: () => api<OrgSettings>(scope.api('/settings')) });

  const [form, setForm] = useState(() => formFrom(scope.org));
  const loaded = settings.data?.organization;
  useEffect(() => {
    if (loaded) setForm(formFrom(loaded));
  }, [loaded]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['orgs'] }),
      queryClient.invalidateQueries({ queryKey: scope.key() }),
    ]);
  };

  const save = useMutation({
    mutationFn: () =>
      api<SaveResult>(scope.api('/settings'), {
        method: 'PATCH',
        json: {
          name: form.name,
          dailyCap: form.dailyCap,
          businessName: form.businessName,
          contactEmail: form.contactEmail,
          wabaId: form.creds.wabaId,
          phoneNumberId: form.creds.phoneNumberId,
          accessToken: form.creds.accessToken,
          appSecret: form.creds.appSecret,
        },
      }),
    onSuccess: refresh,
  });
  const check = useMutation({ mutationFn: () => api<ConnectionCheck>(scope.api('/check'), { method: 'POST' }), onSuccess: refresh });
  const link = useMutation({ mutationFn: () => api(scope.api('/link'), { method: 'POST' }), onSuccess: refresh });

  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = useMutation({
    mutationFn: () => api(scope.api(''), { method: 'DELETE' }),
    onSuccess: async () => {
      try {
        if (localStorage.getItem(LAST_ORG_KEY) === scope.org.slug) localStorage.removeItem(LAST_ORG_KEY);
      } catch {
        /* ignore */
      }
      navigate('/', { replace: true });
      queryClient.removeQueries({ queryKey: scope.key() });
      await queryClient.invalidateQueries({ queryKey: ['orgs'] });
    },
  });

  if (settings.isPending)
    return (
      <div className="flex items-center gap-2 text-slate-400">
        <Spinner /> Loading…
      </div>
    );
  if (settings.isError) return <Alert tone="error">{errorMessage(settings.error)}</Alert>;

  const { organization: org, webhook, privacyUrl } = settings.data;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const linkError = link.isError ? errorMessage(link.error) : (save.data?.linkError ?? null);
  const lastCheck = save.data?.check ?? check.data;

  return (
    <>
      <PageHeader title="Settings" description={`${org.name}: its WhatsApp connection, daily limit and privacy page.`} />

      {!org.credentialsOk && (
        <Alert tone="error" title="The saved token can't be read" className="mb-6">
          This happens if the server's SESSION_SECRET was changed. Paste this organization's access token and app secret again below.
        </Alert>
      )}

      <form onSubmit={submit} className="space-y-6">
        <Card>
          <CardHeader title="Organization" />
          <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="name">
                Name
              </label>
              <input id="name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <p className="mt-1 text-xs text-slate-500">The address (/o/{org.slug}) stays the same.</p>
            </div>
            <div>
              <label className="label" htmlFor="dailyCap">
                Daily limit (people per 24 hours)
              </label>
              <input
                id="dailyCap"
                className="input"
                inputMode="numeric"
                value={form.dailyCap}
                onChange={(e) => setForm({ ...form, dailyCap: e.target.value })}
              />
              <p className="mt-1 text-xs text-slate-500">Match the number's messaging limit in WhatsApp Manager.</p>
            </div>
            <div>
              <label className="label" htmlFor="businessName">
                Business name (privacy page)
              </label>
              <input
                id="businessName"
                className="input"
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                placeholder={org.name}
              />
            </div>
            <div>
              <label className="label" htmlFor="contactEmail">
                Contact email (privacy page)
              </label>
              <input
                id="contactEmail"
                type="email"
                className="input"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="WhatsApp connection"
            description="Leave the token and app secret blank to keep the saved ones. Changes are checked with Meta before they're saved."
            actions={
              <Button variant="secondary" size="sm" onClick={() => check.mutate()} loading={check.isPending} disabled={!org.credentialsOk}>
                Check now
              </Button>
            }
          />
          <div className="space-y-5 px-5 py-5">
            <CredentialFields values={form.creds} onChange={(creds) => setForm({ ...form, creds })} savedTokenHint={org.tokenHint} />
            {org.display?.checkedAt && (
              <p className="text-xs text-slate-500">Last checked with Meta {formatDateTime(org.display.checkedAt)}.</p>
            )}
            {check.isError && <Alert tone="error">{errorMessage(check.error)}</Alert>}
            {lastCheck && <ConnectionResult check={lastCheck} />}
          </div>
        </Card>

        {save.isError && <Alert tone="error">{errorMessage(save.error)}</Alert>}
        {save.isSuccess && !save.isPending && <Alert tone="success">Saved.</Alert>}
        <div className="flex justify-end">
          <Button type="submit" loading={save.isPending}>
            Save changes
          </Button>
        </div>
      </form>

      <div className="mt-8">
        <SetupSteps
          orgName={org.name}
          webhook={webhook}
          privacyUrl={privacyUrl}
          linked={Boolean(org.subscribedAt)}
          linkError={linkError}
          onLink={() => link.mutate()}
          linking={link.isPending}
        />
      </div>

      <Card className="mt-8 border-red-900/50">
        <CardHeader
          title="Delete organization"
          description="Only possible while it has no campaigns, so no sending history is ever lost. Its opt-out list and replies are deleted too."
        />
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          {confirmDelete ? (
            <>
              <span className="text-sm text-slate-300">Delete {org.name} from PromoRelay? This can't be undone.</span>
              <Button variant="danger" onClick={() => remove.mutate()} loading={remove.isPending}>
                Yes, delete
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete organization
            </Button>
          )}
        </div>
        {remove.isError && (
          <div className="px-5 pb-4">
            <Alert tone="error">{errorMessage(remove.error)}</Alert>
          </div>
        )}
      </Card>
    </>
  );
}
