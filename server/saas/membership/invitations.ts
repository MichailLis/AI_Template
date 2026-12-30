import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  accessOf,
  audit,
  empty,
  grants,
  MembershipError,
  parse,
  requireAdmin,
  saveAccess,
  validateAccess,
} from './store';
import type { Context } from './store';

const address = z.strictObject({ email: z.email().max(254), expiresAt: z.date() });
const invitation = address.extend({ access: grants });
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function issue(ctx: Context, input: unknown, initial: boolean) {
  const { tenantId, tx } = ctx;
  const invitedByMembershipId = initial ? null : requireAdmin(ctx);
  if (initial && (!ctx.platform_admin || ctx.status !== 'PENDING'))
    throw new MembershipError(403, 'ACCESS_DENIED');
  const { email, expiresAt, access } = initial
    ? { ...parse(address, input), access: empty }
    : parse(invitation, input);
  if (expiresAt.getTime() <= Date.now()) throw new MembershipError(400, 'INVALID_EXPIRY');
  await validateAccess(ctx, access);
  if (
    !initial &&
    (
      await tx.$queryRaw<{ found: boolean }[]>`SELECT public.member_at_address(${email}) AS found`
    )[0].found
  )
    throw new MembershipError(409, 'ALREADY_MEMBER');
  const kind = initial ? 'INITIAL_ADMIN' : 'STAFF';
  const outstanding = await tx.tenantInvitation.findMany({
    where: { tenantId, kind, acceptedAt: null, revokedAt: null, ...(initial ? {} : { email }) },
    select: { id: true },
  });
  for (const { id } of outstanding) await revokeInvitation(ctx, id);
  const token = randomBytes(32).toString('hex');
  const { id } = await tx.tenantInvitation.create({
    data: { tenantId, kind, email, expiresAt, invitedByMembershipId, tokenHash: digest(token) },
    select: { id: true },
  });
  const key = { tenantId, invitationId: id };
  if (access.permissions.length)
    await tx.invitationPermission.createMany({
      data: access.permissions.map((permission) => ({ ...key, permission })),
    });
  if (access.topics.length)
    await tx.invitationTopic.createMany({
      data: access.topics.map((topicId) => ({ ...key, topicId })),
    });
  if (access.links.length)
    await tx.invitationLink.createMany({
      data: access.links.map((linkId) => ({ ...key, linkId })),
    });
  await audit(
    ctx,
    'INVITATION_ISSUED',
    id,
    { kind, expiresAt: expiresAt.toISOString(), ...access },
    'invitation',
  );
  return { id, token };
}

export async function revokeInvitation(ctx: Context, id: number) {
  const where = { tenantId: ctx.tenantId, id, acceptedAt: null, revokedAt: null };
  const { count } = await ctx.tx.tenantInvitation.updateMany({
    where,
    data: { revokedAt: new Date() },
  });
  if (count !== 1) throw new MembershipError(409, 'INVITATION_CHANGED');
  await audit(ctx, 'INVITATION_REVOKED', id, {}, 'invitation');
}

export async function accept(ctx: Context, token: string) {
  const { tx, tenantId, userId, member } = ctx;
  const denied = new MembershipError(403, 'INVALID_INVITATION');
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw denied;
  const ticket = await tx.tenantInvitation.findFirst({
    where: { tenantId, tokenHash: digest(token), email: ctx.email, revokedAt: null },
  });
  if (!ticket) throw denied;
  if (ticket.acceptedAt) {
    if (!member || ticket.acceptedByMembershipId !== member.id) throw denied;
    return member;
  }
  const initial = ticket.kind === 'INITIAL_ADMIN';
  if (
    member ||
    ticket.expiresAt.getTime() <= Date.now() ||
    ctx.status !== (initial ? 'PENDING' : 'ACTIVE')
  )
    throw denied;
  if (initial && (await tx.tenantMembership.count({ where: { tenantId } }))) throw denied;
  if (!initial) {
    const sender = await tx.tenantMembership.findFirst({
      where: { tenantId, id: ticket.invitedByMembershipId!, role: 'ADMIN', revokedAt: null },
    });
    if (
      !sender ||
      !(
        await tx.$queryRaw<
          { ok: boolean }[]
        >`SELECT public.enabled_member(${sender.id}::integer) AS ok`
      )[0].ok
    )
      throw denied;
  }
  const role = initial ? 'ADMIN' : 'STAFF';
  const row = await tx.tenantMembership.upsert({
    where: { tenantId_userId: { tenantId, userId } },
    create: { tenantId, userId, role },
    update: { role, revokedAt: null, revision: { increment: 1 } },
  });
  await tx.tenantInvitation.update({
    where: { tenantId_id: { tenantId, id: ticket.id } },
    data: { acceptedAt: new Date(), acceptedByMembershipId: row.id },
  });
  if (initial) {
    const [activation] = await tx.$queryRaw<
      { ok: boolean | null }[]
    >`SELECT public.activate_membership() AS ok`;
    if (!activation.ok) throw denied;
  }
  const where = { tenantId, invitationId: ticket.id };
  const access = initial
    ? empty
    : accessOf({
        permissions: await tx.invitationPermission.findMany({ where }),
        topics: await tx.invitationTopic.findMany({ where }),
        links: await tx.invitationLink.findMany({ where }),
      });
  const result = await saveAccess(ctx, null, row, access, 'MEMBER_JOINED');
  await audit(ctx, 'INVITATION_ACCEPTED', ticket.id, { membershipId: row.id }, 'invitation');
  return result;
}
