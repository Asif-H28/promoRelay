import { useState, type ChangeEvent, type ReactNode } from 'react';
import type { ConnectionCheck, WebhookInfo } from '../api/types';
import { formatNumber, formatPhone } from '../lib/format';
import { Badge, Button, Card, CardHeader, cx } from './ui';

export const QUALITY: Record<string, { tone: 'green' | 'amber' | 'red'; label: string }> = {
  GREEN: { tone: 'green', label: 'High quality' },
  YELLOW: { tone: 'amber', label: 'Medium quality' },
  RED: { tone: 'red', label: 'Low quality' },
};

export function displayNumber(phone?: string): string {
  return formatPhone(phone?.replace(/\D/g, ''));
}

export function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div>
      <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100">
          {shown ? value : '•'.repeat(Math.min(value.length, 24))}
        </code>
        {secret && (
          <Button variant="ghost" size="sm" onClick={() => setShown((s) => !s)}>
            {shown ? 'Hide' : 'Show'}
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

function Row({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className={cx(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold',
          ok === true ? 'bg-emerald-600 text-white' : ok === false ? 'bg-red-600 text-white' : 'bg-amber-600 text-white',
        )}
      >
        {ok === true ? '✓' : ok === false ? '!' : '?'}
      </span>
      <div className="min-w-0 text-sm text-slate-300">{children}</div>
    </li>
  );
}

/** What Meta said about a set of credentials. */
export function ConnectionResult({ check }: { check: ConnectionCheck }) {
  const quality = check.phone.quality_rating ? QUALITY[check.phone.quality_rating] : undefined;
  return (
    <ul className="space-y-2.5">
      <Row ok>
        <span className="font-medium text-slate-100">{check.phone.verified_name ?? 'WhatsApp number'}</span>{' '}
        <span className="text-slate-400">{displayNumber(check.phone.display_phone_number)}</span>{' '}
        {quality && <Badge tone={quality.tone}>{quality.label}</Badge>}
      </Row>
      <Row ok={check.templates.sendable > 0 ? true : null}>
        {formatNumber(check.templates.sendable)} approved template{check.templates.sendable === 1 ? '' : 's'} ready to send
        <span className="text-slate-500"> ({formatNumber(check.templates.total)} in the account)</span>
      </Row>
      <Row ok={check.appSecret.ok}>
        {check.appSecret.ok === true
          ? 'App secret matches the token’s Meta app'
          : check.appSecret.ok === false
            ? check.appSecret.message
            : `Couldn't confirm the app secret: ${check.appSecret.message ?? 'unknown error'}`}
      </Row>
    </ul>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-sm font-semibold text-slate-200">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <p className="font-medium text-slate-100">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** The steps done in each client's Meta app so its replies, statuses and STOPs reach PromoRelay. */
export function SetupSteps({
  orgName,
  webhook,
  privacyUrl,
  linked,
  linkError,
  onLink,
  linking,
  footer,
}: {
  orgName: string;
  webhook: WebhookInfo;
  privacyUrl: string;
  linked: boolean;
  linkError?: string | null;
  onLink: () => void;
  linking: boolean;
  footer?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader title={`Connect ${orgName}'s Meta app`} description="Done once per organization, in that business's Meta app on developers.facebook.com." />
      <ol className="space-y-6 px-5 py-5">
        <Step n={1} title="Webhook: Use cases → Customize → Step 2. Production setup → Configure Webhooks">
          <CopyField label="Callback URL" value={webhook.callbackUrl} />
          <CopyField label="Verify token" value={webhook.verifyToken} secret />
          <p className="text-sm text-slate-400">
            Click <span className="text-slate-200">Verify and save</span>, then make sure the webhook fields{' '}
            <code className="text-slate-200">messages</code> and <code className="text-slate-200">message_template_status_update</code> are
            subscribed. Every organization uses this same address and token.
          </p>
        </Step>
        <Step n={2} title="Link the app to the WhatsApp account">
          {linked && !linkError ? (
            <p className="text-sm text-emerald-300">✓ Linked. PromoRelay did this for you.</p>
          ) : (
            <p className="text-sm text-amber-200">{linkError ? `Meta didn't link it: ${linkError}` : 'Not linked yet.'}</p>
          )}
          <Button variant="secondary" size="sm" onClick={onLink} loading={linking}>
            {linked && !linkError ? 'Link again' : 'Try again'}
          </Button>
        </Step>
        <Step n={3} title="Privacy policy, then publish: App settings → Basic">
          <CopyField label="Privacy policy URL" value={privacyUrl} />
          <p className="text-sm text-slate-400">
            Paste it into <span className="text-slate-200">Privacy Policy URL</span>, save, then click <span className="text-slate-200">Publish</span> in
            the left menu. Until the app is published, Meta sends no real delivery updates or replies.
          </p>
        </Step>
      </ol>
      {footer && <div className="border-t border-slate-800 px-5 py-4">{footer}</div>}
    </Card>
  );
}

export interface CredentialValues {
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
}

function Field({ id, label, hint, children }: { id: string; label: string; hint: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children}
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

/** The four values that connect an organization to its WhatsApp number. */
export function CredentialFields({
  values,
  onChange,
  savedTokenHint,
}: {
  values: CredentialValues;
  onChange: (values: CredentialValues) => void;
  /** Set when editing: blank token/secret fields keep the saved ones. */
  savedTokenHint?: string | null;
}) {
  const set = (key: keyof CredentialValues) => (e: ChangeEvent<HTMLInputElement>) => onChange({ ...values, [key]: e.target.value });
  const editing = savedTokenHint !== undefined;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="wabaId" label="WhatsApp Business Account ID" hint="Meta app → Use cases → Customize → Step 1: “Messaging account ID”.">
        <input id="wabaId" className="input font-mono" inputMode="numeric" value={values.wabaId} onChange={set('wabaId')} placeholder="102938475610293" />
      </Field>
      <Field id="phoneNumberId" label="Phone number ID" hint="Same place: “Phone Number ID”. Not the phone number itself.">
        <input
          id="phoneNumberId"
          className="input font-mono"
          inputMode="numeric"
          value={values.phoneNumberId}
          onChange={set('phoneNumberId')}
          placeholder="109283746501928"
        />
      </Field>
      <Field
        id="accessToken"
        label="Access token"
        hint="The business's Settings → System users → Generate token: expiry Never, with whatsapp_business_messaging and whatsapp_business_management."
      >
        <input
          id="accessToken"
          type="password"
          autoComplete="off"
          className="input font-mono"
          value={values.accessToken}
          onChange={set('accessToken')}
          placeholder={editing ? `Saved ${savedTokenHint ?? '(unreadable)'}. Paste a new one to replace it.` : 'EAA…'}
        />
      </Field>
      <Field id="appSecret" label="App secret" hint="Meta app → App settings → Basic → App secret → Show. Used to check that webhooks really come from Meta.">
        <input
          id="appSecret"
          type="password"
          autoComplete="off"
          className="input font-mono"
          value={values.appSecret}
          onChange={set('appSecret')}
          placeholder={editing ? 'Saved. Paste a new one to replace it.' : '32 letters and numbers'}
        />
      </Field>
    </div>
  );
}
