import { QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import {
  acceptInvitation,
  changeStaff,
  inviteStaff,
  listWorkspaces,
  workspaceLogin,
  workspaceLogout,
  workspaceStaff,
} from '@/shared/api/saas-client';

import type { WorkspaceApi } from './types';

const channelName = 'saas-session';
function notify(event: 'enter' | 'exit') {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(event);
  channel.close();
}

function createApi(expire: () => void): WorkspaceApi {
  async function checked<T>(promise: Promise<T>) {
    try {
      return await promise;
    } catch (error) {
      if (error && typeof error === 'object' && 'status' in error && error.status === 401) expire();
      throw error;
    }
  }
  return {
    checked,
    list: (signal) => checked(listWorkspaces({ signal })),
    staff: (slug, signal) => checked(workspaceStaff(encodeURIComponent(slug), { signal })),
    change: async (slug, input) => {
      await checked(changeStaff(encodeURIComponent(slug), input));
    },
    invite: (slug, input) => checked(inviteStaff(encodeURIComponent(slug), input)),
    accept: (token) => checked(acceptInvitation({ token })),
    logout: async () => {
      await checked(workspaceLogout());
      notify('exit');
      expire();
    },
  };
}

function session(onExpire: (client: QueryClient) => void) {
  const client = new QueryClient();
  return { id: crypto.randomUUID(), client, api: createApi(() => onExpire(client)) };
}

export function useWorkspaceSession() {
  const [active, setActive] = useState<ReturnType<typeof session> | null>(() => session(expire));
  function expire(client: QueryClient) {
    setActive((current) => (current?.client === client ? null : current));
  }
  useEffect(() => {
    const client = active?.client;
    const channel =
      typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(channelName);
    if (channel)
      channel.onmessage = ({ data }) => setActive(data === 'enter' ? session(expire) : null);
    return () => {
      channel?.close();
      client?.clear();
    };
  }, [active]);
  async function signIn(email: string, password: string) {
    await workspaceLogin({ email, password });
    notify('enter');
    setActive(session(expire));
  }
  return { active, signIn };
}
