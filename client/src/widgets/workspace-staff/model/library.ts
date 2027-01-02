import { useMutation, useQuery } from '@tanstack/react-query';

import {
  libraryListTemplates,
  libraryListTopics,
  workspaceListLinks,
} from '@/shared/api/saas-library';

import type { Member, Permission, Workspace, WorkspaceApi } from './types';

export function rights(self: Member) {
  const may = (permission: Permission) =>
    self.role === 'ADMIN' || self.permissions.includes(permission);
  const create = may('CREATE_TESTS');
  const edit = may('EDIT_TESTS');
  const publish = may('PUBLISH_TESTS');
  const links = may('MANAGE_LINKS');
  const read = edit || publish || links;
  return { create, edit, publish, links, read, visible: create || read };
}

export type Scope = {
  workspace: Workspace;
  userId: number;
  self: Member;
  api: WorkspaceApi;
  refresh: () => Promise<void>;
  denied: () => void;
};
export function status(error: unknown) {
  if (error && typeof error === 'object' && 'status' in error) return error.status;
}
export function denied(error: unknown) {
  return [401, 403, 404].some((code) => code === status(error));
}

export function useLibraryQuery<T>(
  scope: Scope,
  key: string | [string, ...number[][]],
  load: (slug: string, signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const { workspace, self, userId, api } = scope;
  return useQuery({
    // The calling list supplies its active assignments. Issuing a link changes the staff
    // revision, but must not unmount an authorized draft with unsaved edits.
    queryKey: [
      'workspace-library',
      userId,
      workspace.id,
      workspace.slug,
      self.id,
      self.role,
      enabled,
      key,
    ],
    queryFn: async ({ signal }) => {
      try {
        return await api.checked(load(encodeURIComponent(workspace.slug), signal));
      } catch (error) {
        if (!signal.aborted && denied(error)) scope.denied();
        throw error;
      }
    },
    enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useLibraryAction<T, R>(scope: Scope, run: (slug: string, input: T) => Promise<R>) {
  return useMutation({
    mutationFn: (input: T) =>
      scope.api.checked(run(encodeURIComponent(scope.workspace.slug), input)),
    retry: false,
    gcTime: 0,
    networkMode: 'always',
    onError: (err) => {
      if (denied(err)) scope.denied();
    },
  });
}

export function useLibrary(scope: Scope) {
  const { self } = scope;
  const can = rights(self);
  const templates = useLibraryQuery(
    scope,
    'templates',
    (slug, signal) => libraryListTemplates(slug, { signal }),
    can.create,
  );
  const topics = useLibraryQuery(
    scope,
    ['topics', self.topics],
    (slug, signal) => libraryListTopics(slug, { signal }),
    can.read,
  );
  const links = useLibraryQuery(
    scope,
    ['links', self.topics, self.links],
    (slug, signal) => workspaceListLinks(slug, { signal }),
    can.links,
  );
  const queries = [templates, topics, links].filter((q) => q.isEnabled);
  function refresh() {
    for (const query of queries) void query.refetch();
    void scope.refresh();
  }
  return {
    can,
    templates: templates.data ?? [],
    topics:
      topics.data?.filter(
        (t) => !t.archivedAt && (self.role === 'ADMIN' || self.topics.includes(t.id)),
      ) ?? [],
    links:
      links.data?.filter(
        (l) => !l.archivedAt && (self.role === 'ADMIN' || self.links.includes(l.id)),
      ) ?? [],
    loading: queries.some((q) => q.isPending || !q.isFetchedAfterMount),
    error: queries.some((q) => q.isError),
    unavailable: queries.some((q) => denied(q.error)),
    refresh,
  };
}
