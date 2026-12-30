import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import type { Access, Change, Member, Team, WorkspaceApi } from './types';

export type Confirm = 'leave' | 'revoke' | 'promote';
export type MemberEditorProps = {
  api: WorkspaceApi;
  slug: string;
  team: Team;
  member?: Member;
  onClose: () => void;
  onChanged: (action: Change['action']) => void;
  onError: (error: unknown) => void;
};

export function useMemberEditor({
  api,
  slug,
  team,
  member,
  onClose,
  onChanged,
  onError,
}: MemberEditorProps) {
  const self = member?.id === team.selfId;
  const [confirm, setConfirm] = useState<Confirm | undefined>(
    self && member?.role === 'STAFF' ? 'leave' : undefined,
  );
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState<Access>(() =>
    member?.role === 'STAFF'
      ? { permissions: member.permissions, topics: member.topics, links: member.links }
      : { permissions: [], topics: [], links: [] },
  );
  const save = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      if (!member) return api.invite(slug, { email: email.trim(), access });
      const action: Change['action'] = confirm ?? (member.role === 'ADMIN' ? 'demote' : 'edit');
      const target = { membershipId: member.id, revision: member.revision };
      await api.change(slug, confirm ? { ...target, action } : { ...target, action, access });
      return { action };
    },
  });
  const result = save.data;
  const token = result && 'token' in result ? result.token : undefined;

  const reset = () => {
    if (confirm && !(self && member?.role === 'STAFF')) setConfirm(undefined);
    else onClose();
  };

  function submit() {
    if (save.isPending) return;
    save.mutate(undefined, {
      onSuccess: (data) => {
        if ('action' in data) onChanged(data.action);
      },
      onError,
    });
  }
  return {
    self,
    confirm,
    setConfirm,
    email,
    setEmail,
    access,
    setAccess,
    token,
    reset,
    submit,
    pending: save.isPending,
  };
}

export function useAcceptInvitation(
  api: WorkspaceApi,
  refresh: () => Promise<void>,
  onAccepted: (slug: string) => void,
) {
  const [failed, setFailed] = useState(false);
  const accept = useMutation({
    gcTime: 0,
    mutationFn: async (token: string) => {
      const result = await api.accept(token);
      await refresh();
      return result;
    },
  });
  function submit(code: string) {
    setFailed(false);
    accept.mutate(code, {
      onSuccess: ({ slug }) => onAccepted(slug),
      onError: () => {
        accept.reset();
        setFailed(true);
      },
    });
  }
  return { failed, pending: accept.isPending, submit };
}

export function useLogout(api: WorkspaceApi) {
  const request = useMutation({ mutationFn: () => api.logout(), gcTime: 0 });
  return {
    signOut: () => request.mutate(),
    pending: request.isPending,
    failed: request.isError,
    visible: request.isIdle || request.isError,
  };
}
