import { createContext, useContext } from 'react';
import type { Organization } from './api/types';

/** The organization whose pages are open (everything under /o/<slug>). */
export interface OrgScope {
  org: Organization;
  /** API path for this organization: /orgs/<id>/... */
  api: (path: string) => string;
  /** Page address inside this organization: /o/<slug>/... */
  to: (path?: string) => string;
  /** React Query key that belongs to this organization, so switching never shows another's data. */
  key: (...parts: unknown[]) => unknown[];
}

export const OrgContext = createContext<OrgScope | null>(null);

export function scopeFor(org: Organization): OrgScope {
  return {
    org,
    api: (path) => `/orgs/${org._id}${path}`,
    to: (path = '') => `/o/${org.slug}${path}`,
    key: (...parts) => ['org', org._id, ...parts],
  };
}

export function useOrg(): OrgScope {
  const scope = useContext(OrgContext);
  if (!scope) throw new Error('useOrg() used outside an organization page');
  return scope;
}

export const LAST_ORG_KEY = 'promorelay:lastOrg';
