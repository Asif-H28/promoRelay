import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { ConnectionCheck, OrgCreated } from '../api/types';
import { ConnectionResult, CredentialFields, SetupSteps, type CredentialValues } from '../components/OrgSetup';
import { Alert, Button, Card, CardHeader, PageHeader } from '../components/ui';

const EMPTY: CredentialValues = { wabaId: '', phoneNumberId: '', accessToken: '', appSecret: '' };

export function NewOrganization() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [creds, setCreds] = useState<CredentialValues>(EMPTY);
  const [dailyCap, setDailyCap] = useState('250');
  const [businessName, setBusinessName] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  const check = useMutation({ mutationFn: () => api<ConnectionCheck>('/orgs/check', { method: 'POST', json: creds }) });
  const create = useMutation({
    mutationFn: () =>
      api<OrgCreated>('/orgs', { method: 'POST', json: { name, ...creds, dailyCap, businessName, contactEmail } }),
    onSuccess: () => {
      window.scrollTo({ top: 0 });
      return queryClient.invalidateQueries({ queryKey: ['orgs'] });
    },
  });
  const [linkState, setLinkState] = useState<{ error: string | null } | null>(null);
  const link = useMutation({
    mutationFn: (orgId: string) => api(`/orgs/${orgId}/link`, { method: 'POST' }),
    onSuccess: () => setLinkState({ error: null }),
    onError: (err) => setLinkState({ error: errorMessage(err) }),
  });

  // A result for credentials that have since been edited would be misleading.
  const resetCheck = check.reset;
  useEffect(() => resetCheck(), [creds, resetCheck]);

  const complete = Boolean(name.trim() && creds.wabaId.trim() && creds.phoneNumberId.trim() && creds.accessToken.trim() && creds.appSecret.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (complete) create.mutate();
  };

  if (create.data) {
    const { organization: org, webhook } = create.data;
    const linkError = linkState ? linkState.error : create.data.linkError;
    return (
      <>
        <PageHeader title={`${org.name} is connected`} description="PromoRelay can send from this number. Finish these steps in the business's Meta app so replies and delivery updates come back." />
        <Card className="mb-6">
          <CardHeader title="What Meta reported" />
          <div className="px-5 py-4">
            <ConnectionResult check={create.data.check} />
          </div>
        </Card>
        <SetupSteps
          orgName={org.name}
          webhook={webhook}
          privacyUrl={`${webhook.origin}/privacy/${org.slug}`}
          linked={!linkError}
          linkError={linkError}
          onLink={() => link.mutate(org._id)}
          linking={link.isPending}
          footer={
            <Link to={`/o/${org.slug}`}>
              <Button>Open {org.name}</Button>
            </Link>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Create organization"
        description="Connect one business's WhatsApp number. Set up its Meta app and System User token in that business's own Meta account first."
      />
      <form onSubmit={submit} className="space-y-6">
        <Card>
          <CardHeader title="Organization" />
          <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="name">
                Name
              </label>
              <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sunrise Diagnostics" autoFocus />
              <p className="mt-1 text-xs text-slate-500">Shown in PromoRelay only.</p>
            </div>
            <div>
              <label className="label" htmlFor="dailyCap">
                Daily limit (people per 24 hours)
              </label>
              <input id="dailyCap" className="input" inputMode="numeric" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} />
              <p className="mt-1 text-xs text-slate-500">The number's messaging limit in WhatsApp Manager. 250 until business verification.</p>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="WhatsApp connection" description="From this business's Meta app and Business Settings." />
          <div className="space-y-5 px-5 py-5">
            <CredentialFields values={creds} onChange={setCreds} />
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => check.mutate()} loading={check.isPending} disabled={!(creds.wabaId.trim() && creds.phoneNumberId.trim() && creds.accessToken.trim() && creds.appSecret.trim())}>
                Check connection
              </Button>
              <span className="text-xs text-slate-500">Optional: creating the organization checks it too.</span>
            </div>
            {check.isError && <Alert tone="error">{errorMessage(check.error)}</Alert>}
            {check.data && <ConnectionResult check={check.data} />}
          </div>
        </Card>

        <Card>
          <CardHeader title="Privacy page" description="Meta needs a privacy policy URL before this business's app can be published. PromoRelay hosts one per organization." />
          <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="businessName">
                Business name
              </label>
              <input id="businessName" className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="As customers know it" />
            </div>
            <div>
              <label className="label" htmlFor="contactEmail">
                Contact email
              </label>
              <input id="contactEmail" type="email" className="input" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="privacy@business.com" />
            </div>
          </div>
        </Card>

        {create.isError && <Alert tone="error">{errorMessage(create.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Link to="/organizations">
            <Button variant="secondary">Cancel</Button>
          </Link>
          <Button type="submit" loading={create.isPending} disabled={!complete}>
            Create organization
          </Button>
        </div>
      </form>
    </>
  );
}
