import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { api, ApiError, errorMessage, UNAUTHORIZED_EVENT } from './api/client';
import { Layout } from './components/Layout';
import { Alert, Spinner } from './components/ui';
import { CampaignDetail } from './pages/CampaignDetail';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { NewCampaign } from './pages/NewCampaign';
import { OptOuts } from './pages/OptOuts';
import { Replies } from './pages/Replies';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function AuthGate() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api<{ authenticated: boolean }>('/session'),
    staleTime: Infinity,
  });

  useEffect(() => {
    const onUnauthorized = () => client.setQueryData(['session'], { authenticated: false });
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [client]);

  if (session.isPending)
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-slate-400">
        <Spinner /> Starting up… (on the free plan this can take up to a minute)
      </div>
    );
  if (session.isError)
    return (
      <div className="mx-auto mt-24 max-w-md px-4">
        <Alert tone="error" title="Can't reach the server">
          {errorMessage(session.error)}
        </Alert>
      </div>
    );
  if (!session.data.authenticated) return <Login />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="campaigns/new" element={<NewCampaign />} />
        <Route path="campaigns/:id" element={<CampaignDetail />} />
        <Route path="opt-outs" element={<OptOuts />} />
        <Route path="replies" element={<Replies />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthGate />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
