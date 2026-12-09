import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useOrganizations } from '../api/hooks';
import type { Organization } from '../api/types';
import type { OrgScope } from '../org';
import { displayNumber } from './OrgSetup';
import { cx } from './ui';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cx(
    'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-teal-600/15 text-teal-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100',
  );

/** Where to land in another organization: the same section, except a campaign that only exists in this one. */
function sectionOf(pathname: string, scope: OrgScope | null): string {
  if (!scope) return '';
  const rest = pathname.slice(scope.to().length);
  return /^\/campaigns\/(?!new$)[^/]+/.test(rest) ? '' : rest;
}

function OrgSwitcher({ scope }: { scope: OrgScope | null }) {
  const orgs = useOrganizations();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => setOpen(false), [location.pathname]);

  const choose = (org: Organization) => {
    setOpen(false);
    if (org._id !== scope?.org._id) navigate(`/o/${org.slug}${sectionOf(location.pathname, scope)}`);
  };
  const current = scope?.org;

  return (
    <div ref={ref} className="relative px-3 pb-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-left hover:border-slate-600 hover:bg-slate-800"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-100">{current?.name ?? 'Choose organization'}</span>
          {current && <span className="block truncate text-xs text-slate-400">{displayNumber(current.display?.phoneNumber)}</span>}
        </span>
        <svg viewBox="0 0 20 20" fill="currentColor" className="size-4 shrink-0 text-slate-400" aria-hidden="true">
          <path d="M10 3l4 5H6l4-5zm0 14l-4-5h8l-4 5z" />
        </svg>
      </button>
      {open && (
        <div className="absolute inset-x-3 top-full z-20 mt-1 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-xl shadow-black/40">
          <ul role="listbox" aria-label="Organizations" className="max-h-72 overflow-y-auto py-1">
            {orgs.data?.map((o) => (
              <li key={o._id} role="option" aria-selected={o._id === current?._id}>
                <button
                  type="button"
                  onClick={() => choose(o)}
                  className={cx(
                    'flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-800',
                    o._id === current?._id && 'bg-slate-800/70',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-slate-100">{o.name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {o.display?.verifiedName ? `${o.display.verifiedName} · ` : ''}
                      {displayNumber(o.display?.phoneNumber)}
                    </span>
                  </span>
                  {o.sendingCampaigns ? <span className="size-2 shrink-0 rounded-full bg-teal-400" title="Sending a campaign" /> : null}
                  {o._id === current?._id && <span className="text-xs text-teal-300">✓</span>}
                </button>
              </li>
            ))}
            {orgs.isPending && <li className="px-3 py-2 text-sm text-slate-500">Loading…</li>}
          </ul>
          <div className="border-t border-slate-800 py-1">
            <Link to="/organizations/new" className="block px-3 py-2 text-sm text-teal-300 hover:bg-slate-800">
              + Create organization
            </Link>
            <Link to="/organizations" className="block px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
              Manage organizations
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export function Layout({ scope, children }: { scope: OrgScope | null; children: ReactNode }) {
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => api('/logout', { method: 'POST' }),
    onSuccess: () => queryClient.setQueryData(['session'], { authenticated: false }),
  });
  const org = scope?.org;
  const nav = scope
    ? [
        { to: scope.to(), label: 'Dashboard', end: true },
        { to: scope.to('/campaigns/new'), label: 'New campaign', end: false },
        { to: scope.to('/opt-outs'), label: 'Opt-outs', end: false },
        { to: scope.to('/replies'), label: 'Replies', end: false },
        { to: scope.to('/settings'), label: 'Settings', end: false },
      ]
    : [];

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="text-lg font-semibold tracking-tight text-white">PromoRelay</span>
        </div>
        <OrgSwitcher scope={scope} />
        <nav className="flex flex-1 flex-col gap-1 px-3">
          {nav.map((item) => (
            <NavLink key={item.label} to={item.to} end={item.end} className={navClass}>
              {item.label}
            </NavLink>
          ))}
          <div className="my-2 border-t border-slate-800" />
          <NavLink to="/organizations" end className={navClass}>
            All organizations
          </NavLink>
        </nav>
        <div className="border-t border-slate-800 px-5 py-4 text-xs">
          {org &&
            (org.credentialsOk ? (
              <>
                <p className="text-slate-500">Sending from</p>
                <p className="mt-0.5 font-medium text-slate-200">{org.display?.verifiedName ?? 'WhatsApp number'}</p>
                <p className="text-slate-400">{displayNumber(org.display?.phoneNumber)}</p>
              </>
            ) : (
              <p className="text-red-300">Token needs re-entering in Settings</p>
            ))}
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="mt-3 text-slate-400 underline-offset-2 hover:text-white hover:underline"
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
