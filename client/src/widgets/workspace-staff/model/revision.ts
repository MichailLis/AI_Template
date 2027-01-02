import { useState } from 'react';

import { libraryGetDraft, libraryPublishDraft, librarySaveDraft } from '@/shared/api/saas-library';

import { body, edit, reapply } from './draft';
import { status, useLibraryAction } from './library';

import type { Scope } from './library';
import type { DraftDto } from '@/shared/api/saas-library';

type Operation = 'save' | 'publish' | 'compare' | 'reload';
export function useRevision(scope: Scope, initial: DraftDto, onChanged: () => void) {
  const [base, setBase] = useState(initial);
  const [draft, setDraft] = useState(() => edit(initial));
  const [remote, setRemote] = useState<DraftDto>();
  const [state, setState] = useState<
    'ready' | 'saved' | 'published' | 'conflict' | 'publishedOffline'
  >('ready');
  const dirty = JSON.stringify(draft) !== JSON.stringify(edit(base));
  const topicId = base.topicId;
  const request = useLibraryAction(scope, async (slug, action: Operation) => {
    if (action === 'save') return librarySaveDraft(slug, topicId, body(draft));
    if (action === 'publish') {
      await libraryPublishDraft(slug, topicId, { revision: base.revision });
      return null;
    }
    return libraryGetDraft(slug, topicId);
  });
  function submit(action: Operation) {
    request.mutate(action, {
      onSuccess: (latest) => {
        if (!latest) {
          setState('publishedOffline');
          onChanged();
          submit('reload');
          return;
        }
        if (action === 'compare') {
          setRemote(latest);
          return;
        }
        setRemote(undefined);
        setBase(latest);
        setDraft(edit(latest));
        setState(action === 'save' ? 'saved' : 'published');
        if (action === 'save') onChanged();
      },
      onError: (err) => {
        if (status(err) === 409 && (action === 'save' || action === 'publish')) {
          setState('conflict');
          submit('compare');
        }
      },
    });
  }
  function resolve(local: boolean) {
    if (!remote) return;
    setDraft(local ? reapply(base, draft, remote) : edit(remote));
    setBase(remote);
    setRemote(undefined);
    setState('ready');
    request.reset();
    onChanged();
  }
  return {
    base,
    draft,
    setDraft,
    dirty,
    submit,
    pending: request.isPending,
    error: request.error,
    state,
    remote,
    resolve,
  };
}
