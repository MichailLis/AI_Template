import { randomBytes } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { audit } from '../../membership/store';
import type { ActiveContext } from '../context';
import { assignCreator, authorize, beforeRemoval, scope } from './access';
import type { LinkDto, UpdateLinkDto } from './dto';

const select = {
  id: true,
  topicId: true,
  currentVersionId: true,
  shortCode: true,
  isActive: true,
  archivedAt: true,
} as const;

function view(row: Omit<LinkDto, 'archivedAt'> & { archivedAt: Date | null }): LinkDto {
  return { ...row, archivedAt: row.archivedAt?.toISOString() ?? null };
}

export async function listLinks(ctx: ActiveContext) {
  const { topics, links } = scope(ctx, 'MANAGE_LINKS');
  const rows = await ctx.tx.testPublicLink.findMany({
    where: { tenantId: ctx.tenantId, id: links, topicId: topics },
    select,
    orderBy: { id: 'asc' },
  });
  return rows.map(view);
}

export async function getLink(ctx: ActiveContext, id: number) {
  const row = await ctx.tx.testPublicLink.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenantId, id } },
    select,
  });
  authorize(ctx, 'MANAGE_LINKS', { topicId: row.topicId, linkId: id });
  return view(row);
}

export async function createLink(ctx: ActiveContext, topicId: number) {
  const { tenantId, tx } = ctx;
  const topic = await tx.testTopic.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: topicId } },
    select: {
      archivedAt: true,
      publishedVersion: { select: { id: true, status: true } },
    },
  });
  authorize(ctx, 'MANAGE_LINKS', { topicId });
  if (topic.archivedAt || topic.publishedVersion?.status !== 'PUBLISHED')
    throw new ConflictException('PUBLICATION_UNAVAILABLE');
  const row = await tx.testPublicLink.create({
    data: {
      tenantId,
      topicId,
      currentVersionId: topic.publishedVersion.id,
      shortCode: randomBytes(8).toString('hex').toUpperCase(),
      createdByMembershipId: ctx.member.id,
    },
    select,
  });
  await assignCreator(ctx, { linkId: row.id });
  await audit(ctx, 'PUBLIC_LINK_CREATED', row.id, { topicId }, 'link');
  return view(row);
}

export async function changeLink(
  ctx: ActiveContext,
  id: number,
  change: UpdateLinkDto | 'archive' | 'restore',
) {
  const link = await getLink(ctx, id);
  const update = typeof change !== 'string';
  if (update && link.archivedAt) throw new ConflictException('LINK_ARCHIVED');
  const row = await ctx.tx.testPublicLink.update({
    where: { tenantId_topicId_id: { tenantId: ctx.tenantId, topicId: link.topicId, id } },
    data: update
      ? { isActive: change.isActive }
      : { archivedAt: change === 'archive' ? new Date() : null },
    select,
  });
  const action = update
    ? 'PUBLIC_LINK_UPDATED'
    : change === 'archive'
      ? 'PUBLIC_LINK_ARCHIVED'
      : 'PUBLIC_LINK_RESTORED';
  await audit(ctx, action, id, { topicId: link.topicId }, 'link');
  return view(row);
}

export async function deleteLink(ctx: ActiveContext, id: number) {
  const { topicId } = await getLink(ctx, id);
  await beforeRemoval(ctx, { linkId: id });
  await ctx.tx.testPublicLink.delete({
    where: { tenantId_topicId_id: { tenantId: ctx.tenantId, topicId, id } },
  });
  await audit(ctx, 'PUBLIC_LINK_DELETED', id, { topicId }, 'link');
  return { id };
}
