import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import type { Workspace, WorkspaceApi } from './types';

const channelName = 'workspace-memberships';
const scope = { queryKey: [channelName] };
const directoryKey = [channelName, 'list'];
const teams = { queryKey: [channelName, 'staff'] };
const options = {
  gcTime: 0,
  refetchOnWindowFocus: 'always',
  refetchInterval: 15000,
  retry: false,
} as const;

// A failed background refetch must replace previously authorized data, even in the cache.
async function privateRead<T>(request: () => Promise<T>) {
  try {
    return await request();
  } catch {
    return null;
  }
}

export function useDirectory(api: WorkspaceApi) {
  const client = useQueryClient();
  const events = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(channelName);
    events.current = channel;
    channel.onmessage = () => void client.invalidateQueries(scope);
    return () => {
      events.current = null;
      channel.close();
    };
  }, [client]);

  const directory = useQuery({
    ...options,
    queryKey: directoryKey,
    queryFn: ({ signal }) => privateRead(() => api.list(signal)),
  });
  const refresh = async (reset = false) => {
    events.current?.postMessage('refresh');
    if (!reset) return client.invalidateQueries(scope);
    await Promise.all([
      client.resetQueries(teams),
      client.invalidateQueries({ queryKey: directoryKey }),
    ]);
  };
  return { directory, refresh };
}

export function useTeam(api: WorkspaceApi, userId: number, workspace: Workspace) {
  return useQuery({
    ...options,
    queryKey: [...teams.queryKey, userId, workspace.id, workspace.slug, workspace.role],
    queryFn: ({ signal }) =>
      privateRead(async () => {
        const team = await api.staff(workspace.slug, signal);
        return team.userId === userId ? team : null;
      }),
  });
}
