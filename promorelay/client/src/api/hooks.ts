import { useQuery } from '@tanstack/react-query';
import { useOrg } from '../org';
import { api } from './client';
import type { AppConfig, HeaderMedia, Inspection, Mapping, Organization, TemplateInfo, Usage } from './types';

export function useOrganizations() {
  return useQuery({
    queryKey: ['orgs'],
    queryFn: () => api<{ organizations: Organization[] }>('/orgs').then((r) => r.organizations),
    staleTime: 60_000,
  });
}

export function useTemplates() {
  const scope = useOrg();
  return useQuery({
    queryKey: scope.key('templates'),
    queryFn: () => api<{ templates: TemplateInfo[] }>(scope.api('/templates')).then((r) => r.templates),
    staleTime: 60_000,
  });
}

export function useConfig() {
  const scope = useOrg();
  return useQuery({ queryKey: scope.key('config'), queryFn: () => api<AppConfig>(scope.api('/config')), staleTime: 60_000 });
}

export function useUsage() {
  const scope = useOrg();
  return useQuery({ queryKey: scope.key('usage'), queryFn: () => api<Usage>(scope.api('/usage')), refetchInterval: 30_000 });
}

/** What the server needs to build each message (the preview URL stays in the browser). */
export function campaignPayload(args: {
  template: TemplateInfo;
  inspection: Inspection;
  mapping: Mapping;
  headerMedia: HeaderMedia | null;
  name?: string;
  dryRun?: boolean;
}) {
  const media = args.headerMedia
    ? { mediaId: args.headerMedia.mediaId, link: args.headerMedia.link, filename: args.headerMedia.filename }
    : undefined;
  return {
    templateId: args.template.id,
    phoneColumn: args.inspection.phoneColumn,
    mapping: args.mapping,
    headerMedia: media,
    name: args.name,
    dryRun: args.dryRun,
  };
}
