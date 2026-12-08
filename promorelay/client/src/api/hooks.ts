import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import type { AppConfig, HeaderMedia, Inspection, Mapping, TemplateInfo, Usage } from './types';

export function useTemplates() {
  return useQuery({
    queryKey: ['templates'],
    queryFn: () => api<{ templates: TemplateInfo[] }>('/templates').then((r) => r.templates),
    staleTime: 60_000,
  });
}

export function useConfig() {
  return useQuery({ queryKey: ['config'], queryFn: () => api<AppConfig>('/config'), staleTime: Infinity });
}

export function useUsage() {
  return useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('/usage'), refetchInterval: 30_000 });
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
