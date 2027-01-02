import {
  libraryCopyTemplate,
  libraryMoveLink,
  libraryPublishDraft,
  workspaceCreateLink,
  workspaceCreateTopic,
} from '@/shared/api/saas-library';

import { useLibraryAction } from './library';

import type { Scope } from './library';
import type { CreateTopicDto, LibraryTopicDto, TopicDto } from '@/shared/api/saas-library';

export function useCreateTest(scope: Scope, templateVersionId: number) {
  const request = useLibraryAction(scope, (slug, input: CreateTopicDto) =>
    templateVersionId
      ? libraryCopyTemplate(slug, { templateVersionId, slug: input.slug })
      : workspaceCreateTopic(slug, input),
  );
  function submit(input: CreateTopicDto, onSuccess: (test: TopicDto) => void) {
    if (!request.isPending) request.mutate(input, { onSuccess });
  }
  return { submit, pending: request.isPending, error: request.error };
}

export function usePublication(scope: Scope, topic: LibraryTopicDto, refresh: () => void) {
  const request = useLibraryAction(scope, (slug, revision: number) =>
    libraryPublishDraft(slug, topic.id, { revision }),
  );
  function publish() {
    if (topic.draftRevision && !request.isPending)
      request.mutate(topic.draftRevision, { onSuccess: refresh });
  }
  function reload() {
    request.reset();
    refresh();
  }
  return { publish, reload, pending: request.isPending, error: request.error };
}

export function usePublicLinks(scope: Scope, topic: LibraryTopicDto, refresh: () => void) {
  const request = useLibraryAction(
    scope,
    (slug, update: { linkId: number; versionId: number } | null) =>
      update
        ? libraryMoveLink(slug, update.linkId, { versionId: update.versionId })
        : workspaceCreateLink(slug, { topicId: topic.id }),
  );
  function issue() {
    if (!request.isPending) request.mutate(null, { onSuccess: refresh });
  }
  function move(linkId: number) {
    const versionId = topic.publishedVersionId;
    if (versionId && !request.isPending)
      request.mutate({ linkId, versionId }, { onSuccess: refresh });
  }
  function reload() {
    request.reset();
    refresh();
  }
  return { issue, move, reload, pending: request.isPending, error: request.error };
}
