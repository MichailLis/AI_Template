import { ConflictException } from '@nestjs/common';
import { audit } from '../../membership/store';
import type { ActiveContext } from '../context';
import { assignCreator, authorize, beforeRemoval, scope } from './access';
import type { CreateTopicDto, RenameTopicDto, TopicDto } from './dto';

export const select = {
  id: true,
  slug: true,
  title: true,
  draftVersionId: true,
  publishedVersionId: true,
  archivedAt: true,
} as const;

export function view(row: Omit<TopicDto, 'archivedAt'> & { archivedAt: Date | null }): TopicDto {
  return { ...row, archivedAt: row.archivedAt?.toISOString() ?? null };
}

export async function listTopics(ctx: ActiveContext) {
  const { topics } = scope(ctx, 'EDIT_TESTS');
  const rows = await ctx.tx.testTopic.findMany({
    where: { tenantId: ctx.tenantId, id: topics },
    select,
    orderBy: { id: 'asc' },
  });
  return rows.map(view);
}

export async function getTopic(ctx: ActiveContext, topicId: number) {
  const topic = await ctx.tx.testTopic.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: topicId } },
    select,
  });
  authorize(ctx, 'EDIT_TESTS', { topicId });
  return view(topic);
}

export async function createTopic(
  ctx: ActiveContext,
  { title, slug }: CreateTopicDto,
  sourceTemplateVersionId?: number,
) {
  authorize(ctx, 'CREATE_TESTS', {});
  const { tenantId, tx } = ctx;
  const { id } = await tx.testTopic.create({
    data: { tenantId, title, slug, sourceTemplateVersionId, createdByMembershipId: ctx.member.id },
    select: { id: true },
  });
  const draft = await tx.testTopicVersion.create({
    data: { tenantId, topicId: id, title, versionNumber: 1 },
    select: { id: true },
  });
  const topic = await tx.testTopic.update({
    where: { tenantId_id: { tenantId, id } },
    data: { draftVersionId: draft.id },
    select,
  });
  await assignCreator(ctx, { topicId: id });
  await audit(ctx, 'TOPIC_CREATED', id, {}, 'topic');
  return view(topic);
}

export async function draft(
  ctx: ActiveContext,
  topicId: number,
  action: 'EDIT_TESTS' | 'PUBLISH_TESTS' = 'EDIT_TESTS',
) {
  const topic = await ctx.tx.testTopic.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: topicId } },
    select: {
      archivedAt: true,
      publishedVersionId: true,
      draftVersion: { select: { id: true, status: true, revision: true } },
    },
  });
  authorize(ctx, action, { topicId });
  const version = topic.draftVersion;
  if (version?.status !== 'DRAFT' || version.id === topic.publishedVersionId)
    throw new ConflictException('DRAFT_UNAVAILABLE');
  return { version, archived: topic.archivedAt !== null };
}

export async function editDraft(
  ctx: ActiveContext,
  topicId: number,
  revision: number,
  title?: string,
  action: 'EDIT_TESTS' | 'PUBLISH_TESTS' = 'EDIT_TESTS',
) {
  const { version, archived } = await draft(ctx, topicId, action);
  if (archived) throw new ConflictException('TOPIC_ARCHIVED');
  const { count } = await ctx.tx.testTopicVersion.updateMany({
    where: { tenantId: ctx.tenantId, topicId, id: version.id, status: 'DRAFT', revision },
    data: { revision: { increment: 1 }, title },
  });
  if (!count) throw new ConflictException('REVISION_CONFLICT');
  return version.id;
}

export async function changeTopic(
  ctx: ActiveContext,
  id: number,
  change: RenameTopicDto | 'archive' | 'restore',
) {
  const { tenantId, tx } = ctx;
  const rename = typeof change !== 'string';
  if (rename) await editDraft(ctx, id, change.revision, change.title);
  else await getTopic(ctx, id);
  const topic = await tx.testTopic.update({
    where: { tenantId_id: { tenantId, id } },
    data: rename
      ? { title: change.title }
      : { archivedAt: change === 'archive' ? new Date() : null },
    select,
  });
  const action = rename
    ? 'TOPIC_RENAMED'
    : change === 'archive'
      ? 'TOPIC_ARCHIVED'
      : 'TOPIC_RESTORED';
  await audit(ctx, action, id, {}, 'topic');
  return view(topic);
}

export async function deleteTopic(ctx: ActiveContext, id: number) {
  const { tenantId, tx } = ctx;
  const topic = await getTopic(ctx, id);
  if (topic.publishedVersionId !== null) throw new ConflictException('PUBLISHED_TOPIC');
  const where = { tenantId_id: { tenantId, id } };
  await beforeRemoval(ctx, { topicId: id });
  await tx.testTopic.update({ where, data: { draftVersionId: null } });
  // Published snapshots, links and historical attempts retain their restrictive FKs.
  await tx.testTopicVersion.deleteMany({ where: { tenantId, topicId: id, status: 'DRAFT' } });
  await tx.testTopic.delete({ where });
  await audit(ctx, 'TOPIC_DELETED', id, {}, 'topic');
  return { id };
}
