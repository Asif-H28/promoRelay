import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet } from 'react-router';
import { api } from '../api/client';
import type { Overview } from '../api/types';
import { formatPhone } from '../lib/format';
import { cx } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/campaigns/new', label: 'New campaign', end: false },
  { to: '/opt-outs', label: 'Opt-outs', end: false },
  { to: '/replies', label: 'Replies', end: false },
];

export function Layout() {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview') });
  const logout = useMutation({
    mutationFn: () => api('/logout', { method: 'POST' }),
    onSuccess: () => queryClient.setQueryData(['session'], { authenticated: false }),
  });
  const account = overview.data?.account;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="text-lg font-semibold tracking-tight text-white">PromoRelay</span>
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cx(
                  'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-teal-600/15 text-teal-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100',
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 px-5 py-4 text-xs">
          {account?.ok ? (
            <>
              <p className="text-slate-500">Sending from</p>
              <p className="mt-0.5 font-medium text-slate-200">{account.verifiedName ?? 'WhatsApp number'}</p>
              <p className="text-slate-400">{formatPhone(account.displayPhoneNumber?.replace(/\D/g, ''))}</p>
            </>
          ) : account ? (
            <p className="text-red-300">WhatsApp not connected</p>
          ) : null}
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
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
