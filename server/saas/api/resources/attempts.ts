import { ForbiddenException } from '@nestjs/common';
import { audit } from '../../membership/store';
import type { ActiveContext } from '../context';
import { authorize, scope } from './access';
import type { AttemptDto } from './dto';

const select = {
  id: true,
  topicId: true,
  linkId: true,
  versionId: true,
  attemptNumber: true,
  status: true,
  startedAt: true,
  finishedAt: true,
} as const;

function view(
  row: Omit<AttemptDto, 'startedAt' | 'finishedAt'> & {
    startedAt: Date;
    finishedAt: Date | null;
  },
): AttemptDto {
  return {
    ...row,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

export async function listAttempts(ctx: ActiveContext, linkId?: number) {
  if (linkId !== undefined) {
    await ctx.tx.testPublicLink.findUniqueOrThrow({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: linkId } },
      select: { id: true },
    });
    authorize(ctx, 'VIEW_RESULTS', { linkId });
  }
  const rows = await ctx.tx.testStudentAttempt.findMany({
    where: { tenantId: ctx.tenantId, linkId: linkId ?? scope(ctx, 'VIEW_RESULTS').links },
    select,
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map(view);
}

export async function getAttempt(ctx: ActiveContext, id: number) {
  const row = await ctx.tx.testStudentAttempt.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenantId, id } },
    select,
  });
  authorize(ctx, 'VIEW_RESULTS', { linkId: row.linkId });
  return view(row);
}

export async function history(ctx: ActiveContext, id: number) {
  const { tenantId, tx } = ctx;
  const { linkId, studentKeyHash } = await tx.testStudentAttempt.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id } },
    select: { linkId: true, studentKeyHash: true },
  });
  authorize(ctx, 'VIEW_RESULTS', { linkId });
  const rows = await tx.testStudentAttempt.findMany({
    where: { tenantId, linkId, studentKeyHash },
    select,
    orderBy: { attemptNumber: 'desc' },
  });
  return rows.map(view);
}

export async function deleteAttempt(ctx: ActiveContext, id: number) {
  if (ctx.member.role !== 'ADMIN') {
    await getAttempt(ctx, id);
    throw new ForbiddenException();
  }
  const { linkId } = await ctx.tx.testStudentAttempt.delete({
    where: { tenantId_id: { tenantId: ctx.tenantId, id } },
    select: { linkId: true },
  });
  await audit(ctx, 'ATTEMPT_DELETED', id, { linkId }, 'attempt');
  return { id };
}
