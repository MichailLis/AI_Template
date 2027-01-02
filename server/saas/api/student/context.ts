import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../.prisma/client/client';
import type { PrismaClient } from '../../.prisma/client/client';

async function resolve(tx: Prisma.TransactionClient, code: string) {
  const [route] = await tx.$queryRaw<
    { id: number | null }[]
  >`SELECT public.api_link(${code}) AS id`;
  if (!route.id) throw new NotFoundException();
  const tenantId = route.id;
  await tx.$queryRaw`SELECT set_config('app.tenant_id',${String(tenantId)},true)`;
  const now = new Date();
  const link = await tx.testPublicLink.findFirstOrThrow({
    where: {
      tenantId,
      shortCode: code,
      isActive: true,
      archivedAt: null,
      currentVersion: { status: 'PUBLISHED', topic: { archivedAt: null } },
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    },
    select: {
      id: true,
      topicId: true,
      currentVersionId: true,
      entryProfileMode: true,
      maxAttemptsPerStudent: true,
      timeLimitMinutes: true,
      allowResume: true,
      currentVersion: { select: { title: true, versionNumber: true } },
    },
  });
  return { tx, tenantId, now, link };
}

export type StudentContext = Awaited<ReturnType<typeof resolve>>;

export async function withLink<T>(
  db: PrismaClient,
  code: string,
  run: (ctx: StudentContext) => Promise<T>,
) {
  try {
    return await db.$transaction(async (tx) => run(await resolve(tx, code)), {
      isolationLevel: 'RepeatableRead',
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      throw new ConflictException();
    }
    throw error;
  }
}

export function attemptWhere({ tenantId, link, now }: StudentContext, token: string) {
  return {
    tenantId,
    linkId: link.id,
    resumeToken: token,
    anonymizedAt: null,
    status: { not: 'EXPIRED' as const },
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}
