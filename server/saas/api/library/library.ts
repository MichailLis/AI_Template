import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { validateVisualPublication } from '../../../src/tests/visual-v1';
import { audit } from '../../membership/store';
import type { ActiveContext } from '../context';
import { authorize } from '../resources/access';
import type { RevisionDto } from '../resources/dto';
import { getLink } from '../resources/links';
import * as topics from '../resources/topics';
import type {
  CopyTemplateDto,
  LibraryTopicDto,
  MoveLinkDto,
  SaveDraftDto,
  TemplateDto,
} from './dto';
import {
  checkedQuestions,
  fromVisual,
  insertQuestions,
  loadVersion,
  merge,
  view,
} from './snapshot';

export function listTemplates(ctx: ActiveContext) {
  authorize(ctx, 'CREATE_TESTS', {});
  return ctx.tx.$queryRaw<TemplateDto[]>`SELECT id, "versionNumber", content->>'title' AS title
    FROM public.api_templates WHERE content->>'engineVersion'='visual-v1' ORDER BY title,id DESC`;
}

export async function copyTemplate(
  ctx: ActiveContext,
  { templateVersionId, slug }: CopyTemplateDto,
) {
  authorize(ctx, 'CREATE_TESTS', {});
  const { tx, tenantId } = ctx;
  const [template] = await tx.$queryRaw<
    { content: unknown }[]
  >`SELECT content FROM public.api_templates WHERE id=${templateVersionId}::integer`;
  if (!template) throw new NotFoundException();
  const valid = validateVisualPublication(template.content);
  if (!valid.ok) throw new BadRequestException();
  const { title, rows, scoringConfig } = fromVisual(valid.value);
  const topic = await topics.createTopic(ctx, { slug, title }, templateVersionId);
  const versionId = topic.draftVersionId!;
  await tx.testTopicVersion.update({
    where: { tenantId_id: { tenantId, id: versionId } },
    data: { scoringKind: 'VISUAL_V1', scoringConfig },
  });
  await insertQuestions(ctx, versionId, rows);
  await audit(ctx, 'TEMPLATE_COPIED', topic.id, { templateVersionId, versionId }, 'topic');
  return topic;
}

export async function listTopics({
  tx,
  tenantId,
  member,
}: ActiveContext): Promise<LibraryTopicDto[]> {
  const admin = member.role === 'ADMIN';
  if (
    !admin &&
    !member.permissions.some((p) => ['EDIT_TESTS', 'PUBLISH_TESTS', 'MANAGE_LINKS'].includes(p))
  )
    throw new ForbiddenException();
  const rows = await tx.testTopic.findMany({
    where: { tenantId, id: admin ? undefined : { in: member.topics } },
    select: {
      ...topics.select,
      draftVersion: { select: { revision: true } },
      publishedVersion: { select: { versionNumber: true } },
    },
    orderBy: { id: 'asc' },
  });
  return rows.map(({ draftVersion, publishedVersion, ...topic }) => ({
    ...topics.view(topic),
    draftRevision: draftVersion?.revision ?? null,
    publishedVersionNumber: publishedVersion?.versionNumber ?? null,
  }));
}

export async function getDraft(ctx: ActiveContext, topicId: number) {
  const { version } = await topics.draft(ctx, topicId);
  return view(version.id, await loadVersion(ctx, version.id));
}

export async function saveDraft(ctx: ActiveContext, topicId: number, body: SaveDraftDto) {
  const { tx, tenantId } = ctx;
  const versionId = await topics.editDraft(ctx, topicId, body.revision, body.title);
  const version = await loadVersion(ctx, versionId);
  const { rows, removedKeys } = merge(version.questions, body.questions);
  const result = view(versionId, { ...version, questions: rows });
  await tx.testTopic.update({
    where: { tenantId_id: { tenantId, id: topicId } },
    data: { title: body.title },
  });
  await tx.testQuestion.deleteMany({ where: { tenantId, versionId } });
  await insertQuestions(ctx, versionId, rows);
  await audit(
    ctx,
    'DRAFT_SAVED',
    topicId,
    { versionId, revision: result.revision, removedKeys },
    'topic',
  );
  return result;
}

export async function publishDraft(ctx: ActiveContext, topicId: number, { revision }: RevisionDto) {
  const { tx, tenantId } = ctx;
  const id = await topics.editDraft(ctx, topicId, revision, undefined, 'PUBLISH_TESTS');
  const current = await loadVersion(ctx, id);
  const rows = checkedQuestions(current);
  const { title, description, analysisPromptVersionId, scoringKind, scoringConfig, versionNumber } =
    current;
  await tx.testTopicVersion.update({
    where: { tenantId_id: { tenantId, id } },
    data: { status: 'PUBLISHED', publishedAt: new Date() },
  });
  const next = await tx.testTopicVersion.create({
    data: {
      tenantId,
      topicId,
      versionNumber: versionNumber + 1,
      revision: current.revision,
      title,
      description,
      analysisPromptVersionId,
      scoringKind,
      scoringConfig: scoringConfig ?? undefined,
    },
    select: { id: true },
  });
  await insertQuestions(ctx, next.id, rows);
  const topic = await tx.testTopic.update({
    where: { tenantId_id: { tenantId, id: topicId } },
    data: { publishedVersionId: id, draftVersionId: next.id },
    select: topics.select,
  });
  await audit(
    ctx,
    'TOPIC_PUBLISHED',
    topicId,
    { versionId: id, versionNumber, revision: current.revision },
    'topic',
  );
  return topics.view(topic);
}

export async function moveLink(ctx: ActiveContext, id: number, { versionId }: MoveLinkDto) {
  const { tx, tenantId } = ctx;
  const { topicId, archivedAt, currentVersionId } = await getLink(ctx, id);
  if (archivedAt) throw new ConflictException();
  await tx.testTopicVersion.findFirstOrThrow({
    where: { tenantId, topicId, id: versionId, status: 'PUBLISHED', topic: { archivedAt: null } },
    select: { id: true },
  });
  await tx.testPublicLink.update({
    where: { tenantId_topicId_id: { tenantId, topicId, id } },
    data: { currentVersionId: versionId },
  });
  await audit(
    ctx,
    'PUBLIC_LINK_MOVED',
    id,
    { topicId, from: currentVersionId, to: versionId },
    'link',
  );
  return getLink(ctx, id);
}
