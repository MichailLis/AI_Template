import { z } from 'zod';
import { Permission } from '../.prisma/client/enums';
import type { PrismaClient, Prisma } from '../.prisma/client/client';
import type { Access, Actor, Member } from './types';

export class MembershipError extends Error {
  constructor(
    readonly status: 400 | 403 | 409,
    readonly code: string,
  ) {
    super(code);
  }
}

export const id = z.int32().positive();
const identity = z.strictObject({ tenantId: id, userId: id });
export const grants = z.strictObject({
  permissions: z.array(z.enum(Permission)),
  topics: z.array(id),
  links: z.array(id),
});
export const empty: Access = { permissions: [], topics: [], links: [] };

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new MembershipError(400, 'INVALID_INPUT');
  return result.data;
}

type GrantRows = {
  permissions: { permission: Permission }[];
  topics: { topicId: number }[];
  links: { linkId: number }[];
};
export function accessOf(rows: GrantRows): Access {
  return {
    permissions: rows.permissions.map((p) => p.permission).sort(),
    topics: rows.topics.map((t) => t.topicId).sort((a, b) => a - b),
    links: rows.links.map((l) => l.linkId).sort((a, b) => a - b),
  };
}
type MemberRow = Pick<Member, 'id' | 'role' | 'revision'>;
export async function snapshot(
  tx: Prisma.TransactionClient,
  tenantId: number,
  row: MemberRow,
): Promise<Member> {
  const { id, role, revision } = row;
  const where = { tenantId, membershipId: id };
  // Use one query at a time on the interactive transaction's pg connection.
  return {
    id,
    role,
    revision,
    ...accessOf({
      permissions: await tx.membershipPermission.findMany({ where }),
      topics: await tx.topicAssignment.findMany({ where }),
      links: await tx.linkAssignment.findMany({ where }),
    }),
  };
}

type Identity = {
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
  email: string;
  platform_admin: boolean;
};
export type Context = Actor & Identity & { tx: Prisma.TransactionClient; member: Member | null };

// Identity comes from the authenticated server boundary, never from a submitted role or email.
export type ActorSource = Actor | ((tx: Prisma.TransactionClient) => Promise<Actor>);
export function scoped<T>(
  db: PrismaClient,
  actor: ActorSource,
  writing: boolean,
  run: (ctx: Context) => Promise<T>,
) {
  return db.$transaction(
    async (tx) => {
      const { tenantId, userId } = parse(
        identity,
        typeof actor === 'function' ? await actor(tx) : actor,
      );
      const [connection] = await tx.$queryRaw<{ role: string }[]>`
        SELECT current_user::text AS role,
          set_config('app.tenant_id',${String(tenantId)},true) AS tenant,
          set_config('app.user_id',${String(userId)},true) AS actor`;
      if (connection.role !== 'saas_app') throw new MembershipError(403, 'ACCESS_DENIED');
      const [account] = await tx.$queryRaw<
        Identity[]
      >`SELECT * FROM public.membership_actor(${writing})`;
      if (!account || account.status === 'SUSPENDED')
        throw new MembershipError(403, 'ACCESS_DENIED');
      const row = await tx.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
      });
      const member = row && !row.revokedAt ? await snapshot(tx, tenantId, row) : null;
      return run({ tx, tenantId, userId, ...account, member });
    },
    { isolationLevel: 'ReadCommitted' },
  );
}

export function requireAdmin(ctx: Context) {
  if (ctx.status !== 'ACTIVE' || ctx.member?.role !== 'ADMIN')
    throw new MembershipError(403, 'ACCESS_DENIED');
  return ctx.member.id;
}

export async function validateAccess({ tenantId, tx }: Context, access: Access) {
  const { topics, links, permissions } = access;
  if (
    new Set(permissions).size !== permissions.length ||
    (topics.length &&
      (await tx.testTopic.count({ where: { tenantId, id: { in: topics } } })) !== topics.length) ||
    (links.length &&
      (await tx.testPublicLink.count({ where: { tenantId, id: { in: links } } })) !== links.length)
  )
    throw new MembershipError(400, 'INVALID_ASSIGNMENT');
}

function difference(a: Access, b: Access): Access {
  return {
    permissions: a.permissions.filter((p) => !b.permissions.includes(p)),
    topics: a.topics.filter((t) => !b.topics.includes(t)),
    links: a.links.filter((l) => !b.links.includes(l)),
  };
}

export async function audit(
  ctx: Context,
  action: string,
  entityId: number,
  changes: Prisma.InputJsonObject,
  entityType = 'membership',
) {
  await ctx.tx.tenantAuditEvent.create({
    data: {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorMembershipId: ctx.member?.id ?? null,
      action,
      entityType,
      entityId: String(entityId),
      changes,
    },
  });
}

// A single path for invitation acceptance, editing, role changes and revocation.
export async function saveAccess(
  ctx: Context,
  before: Member | null,
  row: MemberRow,
  access: Access,
  action: string,
) {
  const { tenantId, tx } = ctx;
  const key = { tenantId, membershipId: row.id };
  await tx.membershipPermission.deleteMany({ where: key });
  await tx.topicAssignment.deleteMany({ where: key });
  await tx.linkAssignment.deleteMany({ where: key });
  if (access.permissions.length)
    await tx.membershipPermission.createMany({
      data: access.permissions.map((permission) => ({ ...key, permission })),
    });
  if (access.topics.length)
    await tx.topicAssignment.createMany({
      data: access.topics.map((topicId) => ({ ...key, topicId })),
    });
  if (access.links.length)
    await tx.linkAssignment.createMany({
      data: access.links.map((linkId) => ({ ...key, linkId })),
    });
  const result = await snapshot(tx, tenantId, row);
  await audit(ctx, action, row.id, {
    revision: row.revision,
    from: before?.role ?? null,
    to: row.role,
    added: difference(result, before ?? empty),
    removed: difference(before ?? empty, result),
  });
  return result;
}
