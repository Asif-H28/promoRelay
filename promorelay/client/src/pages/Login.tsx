import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import { Alert, Button } from '../components/ui';

export function Login() {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: () => api('/login', { method: 'POST', json: { password } }),
    onSuccess: () => queryClient.setQueryData(['session'], { authenticated: true }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-10" />
          <div>
            <h1 className="text-xl font-semibold text-white">PromoRelay</h1>
            <p className="text-sm text-slate-400">WhatsApp campaigns</p>
          </div>
        </div>
        <label className="label" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          type="password"
          className="input"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {login.isError && (
          <Alert tone="error" className="mt-4">
            {errorMessage(login.error)}
          </Alert>
        )}
        <Button type="submit" className="mt-6 w-full" loading={login.isPending} disabled={!password}>
          Sign in
        </Button>
      </form>
    </div>
  );
}
