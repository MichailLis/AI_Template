import { z } from 'zod';
import type { PrismaClient } from '../.prisma/client/client';
import { allows } from './access';
import { accept, issue, revokeInvitation } from './invitations';
import {
  empty,
  grants,
  id,
  MembershipError,
  parse,
  requireAdmin,
  saveAccess,
  scoped,
  snapshot,
  validateAccess,
} from './store';
import type { Action, Resource } from './types';
import type { ActorSource } from './store';

export { MembershipError } from './store';
export { presets } from './access';
export type { Access, Actor, Action, Member, Resource } from './types';

const target = { membershipId: id, revision: id };
const change = z.discriminatedUnion('action', [
  z.strictObject({ ...target, action: z.enum(['edit', 'demote']), access: grants }),
  z.strictObject({ ...target, action: z.enum(['promote', 'revoke', 'leave']) }),
]);

export class Memberships {
  constructor(private readonly db: PrismaClient) {}

  issueInitial(actor: ActorSource, input: unknown) {
    return scoped(this.db, actor, true, (ctx) => issue(ctx, input, true));
  }
  invite(actor: ActorSource, input: unknown) {
    return scoped(this.db, actor, true, (ctx) => issue(ctx, input, false));
  }
  cancel(actor: ActorSource, invitationId: number) {
    return scoped(this.db, actor, true, (ctx) => {
      requireAdmin(ctx);
      return revokeInvitation(ctx, parse(id, invitationId));
    });
  }
  accept(actor: ActorSource, token: string) {
    return scoped(this.db, actor, true, (ctx) => accept(ctx, token));
  }

  change(actor: ActorSource, input: unknown) {
    return scoped(this.db, actor, true, async (ctx) => {
      const { tx, tenantId } = ctx;
      const command = parse(change, input);
      const { action, membershipId, revision } = command;
      if (action === 'leave') {
        if (ctx.status !== 'ACTIVE' || ctx.member?.id !== membershipId)
          throw new MembershipError(403, 'ACCESS_DENIED');
      } else requireAdmin(ctx);
      const where = { tenantId_id: { tenantId, id: membershipId } };
      const row = await tx.tenantMembership.findUnique({ where });
      if (!row || row.revokedAt) throw new MembershipError(403, 'ACCESS_DENIED');
      if (row.revision !== revision) throw new MembershipError(409, 'REVISION_CONFLICT');
      const admin = row.role === 'ADMIN';
      if ((admin && (action === 'promote' || action === 'edit')) || (!admin && action === 'demote'))
        throw new MembershipError(409, 'ROLE_CONFLICT');
      const revoke = action === 'leave' || action === 'revoke';
      if (admin) {
        const [others] = await tx.$queryRaw<{ ok: boolean }[]>`
          SELECT EXISTS(SELECT FROM memberships WHERE "tenantId"=${tenantId} AND id<>${membershipId}
            AND role='ADMIN' AND "revokedAt" IS NULL AND public.enabled_member(id)) AS ok`;
        if (!others.ok) throw new MembershipError(409, 'LAST_ADMIN');
        const pending = await tx.tenantInvitation.findMany({
          where: {
            tenantId,
            invitedByMembershipId: membershipId,
            acceptedAt: null,
            revokedAt: null,
          },
          select: { id: true },
        });
        for (const ticket of pending) await revokeInvitation(ctx, ticket.id);
      }
      const access = 'access' in command ? command.access : empty;
      await validateAccess(ctx, access);
      const updated = await tx.tenantMembership.update({
        where,
        data: {
          role: action === 'promote' ? 'ADMIN' : 'STAFF',
          revision: { increment: 1 },
          revokedAt: revoke ? new Date() : null,
        },
      });
      return saveAccess(
        ctx,
        await snapshot(tx, tenantId, row),
        updated,
        access,
        'MEMBER_' + action.toUpperCase(),
      );
    });
  }

  // Preview only. B1 must check and perform the protected operation in one transaction.
  async can(actor: ActorSource, action: Action, resource: Resource = {}) {
    try {
      return await scoped(this.db, actor, false, async (ctx) => {
        const { member, tenantId, tx } = ctx;
        if (!member || ctx.status !== 'ACTIVE') return false;
        const { topicId, linkId } = parse(
          z.strictObject({ topicId: id.optional(), linkId: id.optional() }),
          resource,
        );
        if (linkId !== undefined) {
          const link = await tx.testPublicLink.findUnique({
            where: { tenantId_id: { tenantId, id: linkId } },
            select: { topicId: true },
          });
          if (!link || (topicId !== undefined && link.topicId !== topicId)) return false;
          return allows(member, action, { linkId, topicId: link.topicId });
        }
        if (
          topicId !== undefined &&
          !(await tx.testTopic.findUnique({
            where: { tenantId_id: { tenantId, id: topicId } },
            select: { id: true },
          }))
        )
          return false;
        return allows(member, action, { topicId });
      });
    } catch (error) {
      if (error instanceof MembershipError && error.status === 403) return false;
      throw error;
    }
  }
}
