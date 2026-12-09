import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useParams } from 'react-router';
import { api, ApiError, errorMessage, UNAUTHORIZED_EVENT } from './api/client';
import { useOrganizations } from './api/hooks';
import { Layout } from './components/Layout';
import { Alert, Spinner } from './components/ui';
import { LAST_ORG_KEY, OrgContext, scopeFor, useOrg } from './org';
import { CampaignDetail } from './pages/CampaignDetail';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { NewCampaign } from './pages/NewCampaign';
import { NewOrganization } from './pages/NewOrganization';
import { OptOuts } from './pages/OptOuts';
import { OrganizationSettings } from './pages/OrganizationSettings';
import { Organizations } from './pages/Organizations';
import { Replies } from './pages/Replies';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

function Loading() {
  return (
    <div className="flex items-center gap-2 text-slate-400">
      <Spinner /> Loading…
    </div>
  );
}

function lastOrgSlug(): string | null {
  try {
    return localStorage.getItem(LAST_ORG_KEY);
  } catch {
    return null;
  }
}

/** "/" opens the organization used last, the first one, or the form to create one. */
function Home() {
  const orgs = useOrganizations();
  if (orgs.isPending)
    return (
      <Layout scope={null}>
        <Loading />
      </Layout>
    );
  if (orgs.isError)
    return (
      <Layout scope={null}>
        <Alert tone="error">{errorMessage(orgs.error)}</Alert>
      </Layout>
    );
  if (orgs.data.length === 0) return <Navigate to="/organizations/new" replace />;
  const last = lastOrgSlug();
  const org = orgs.data.find((o) => o.slug === last) ?? orgs.data[0];
  return <Navigate to={`/o/${org.slug}`} replace />;
}

/** Everything under /o/<slug>: the organization's pages, with its data only. */
function OrgRoute() {
  const { slug } = useParams();
  const orgs = useOrganizations();
  const org = orgs.data?.find((o) => o.slug === slug);
  const scope = useMemo(() => (org ? scopeFor(org) : null), [org]);

  useEffect(() => {
    if (!org) return;
    try {
      localStorage.setItem(LAST_ORG_KEY, org.slug);
    } catch {
      /* private mode: just don't remember */
    }
  }, [org]);

  if (!scope)
    return (
      <Layout scope={null}>
        {orgs.isPending ? (
          <Loading />
        ) : orgs.isError ? (
          <Alert tone="error">{errorMessage(orgs.error)}</Alert>
        ) : (
          <Alert tone="error" title="Organization not found">
            It may have been deleted.{' '}
            <Link to="/organizations" className="underline">
              See all organizations
            </Link>
          </Alert>
        )}
      </Layout>
    );

  return (
    <OrgContext.Provider value={scope}>
      <Layout scope={scope}>
        <Outlet key={scope.org._id} />
      </Layout>
    </OrgContext.Provider>
  );
}

function OrgHome() {
  return <Navigate to={useOrg().to()} replace />;
}

function PlainLayout() {
  return (
    <Layout scope={null}>
      <Outlet />
    </Layout>
  );
}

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
      <Route index element={<Home />} />
      <Route path="o/:slug" element={<OrgRoute />}>
        <Route index element={<Dashboard />} />
        <Route path="campaigns/new" element={<NewCampaign />} />
        <Route path="campaigns/:id" element={<CampaignDetail />} />
        <Route path="opt-outs" element={<OptOuts />} />
        <Route path="replies" element={<Replies />} />
        <Route path="settings" element={<OrganizationSettings />} />
        <Route path="*" element={<OrgHome />} />
      </Route>
      <Route element={<PlainLayout />}>
        <Route path="organizations" element={<Organizations />} />
        <Route path="organizations/new" element={<NewOrganization />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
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
