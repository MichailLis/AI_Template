import { ForbiddenException } from '@nestjs/common';
import type { Action, Resource } from '../../membership';
import { allows } from '../../membership/access';
import { audit } from '../../membership/store';
import type { ActiveContext } from '../context';

export function authorize(ctx: ActiveContext, action: Action, resource: Resource) {
  if (!allows(ctx.member, action, resource)) throw new ForbiddenException();
}

export function scope(
  ctx: ActiveContext,
  permission: 'EDIT_TESTS' | 'MANAGE_LINKS' | 'VIEW_RESULTS',
) {
  const { member } = ctx;
  if (member.role === 'ADMIN') return {};
  if (!member.permissions.includes(permission)) throw new ForbiddenException();
  return { topics: { in: member.topics }, links: { in: member.links } };
}

// Assignment changes participate in the same revision check as staff management.
export async function assignCreator(
  ctx: ActiveContext,
  target: { topicId: number } | { linkId: number },
) {
  const { member, tenantId, tx } = ctx;
  if (member.role === 'ADMIN') return;
  const membershipId = member.id;
  if ('topicId' in target)
    await tx.topicAssignment.create({ data: { tenantId, membershipId, ...target } });
  else await tx.linkAssignment.create({ data: { tenantId, membershipId, ...target } });
  const { revision } = await tx.tenantMembership.update({
    where: { tenantId_id: { tenantId, id: membershipId } },
    data: { revision: { increment: 1 } },
    select: { revision: true },
  });
  await audit(ctx, 'MEMBER_ASSIGNED', membershipId, { revision, added: target });
}

export async function beforeRemoval(
  ctx: ActiveContext,
  target: { topicId: number } | { linkId: number },
) {
  const { tenantId, tx } = ctx;
  // Deletion cascades into assignments. Invalidate stale access forms in this transaction.
  const assigned =
    'topicId' in target
      ? { topics: { some: { tenantId, ...target } } }
      : { links: { some: { tenantId, ...target } } };
  const affected = await tx.tenantMembership.updateManyAndReturn({
    where: { tenantId, ...assigned },
    data: { revision: { increment: 1 } },
    select: { id: true, revision: true },
  });
  for (const { id, revision } of affected)
    await audit(ctx, 'MEMBER_UNASSIGNED', id, { revision, removed: target });
}
