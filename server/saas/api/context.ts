import { createHash } from 'node:crypto';
import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaClient } from '../.prisma/client/client';
import type { Prisma } from '../.prisma/client/client';
import { scoped } from '../membership/store';
import type { Context } from '../membership/store';
import type { Member } from '../membership/types';

type Tx = Prisma.TransactionClient;
export type ActiveContext = Context & { member: Member };
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const cookieName = 'saas_session';
function sessionOf(ctx: ExecutionContext) {
  const cookie = ctx.switchToHttp().getRequest<Request>().headers.cookie ?? '';
  const token = cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException();
  return token;
}
export const SessionToken = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  sessionOf(ctx),
);

export async function identity(tx: Tx, session: string) {
  const [account] = await tx.$queryRaw<
    { id: number; admin: boolean }[]
  >`SELECT * FROM public.api_session(${digest(session)})`;
  if (!account) throw new UnauthorizedException();
  return account;
}

@Injectable()
export class AtGuard implements CanActivate {
  constructor(private readonly db: PrismaClient) {}
  async canActivate(ctx: ExecutionContext) {
    await identity(this.db, sessionOf(ctx));
    return true;
  }
}
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly db: PrismaClient) {}
  async canActivate(ctx: ExecutionContext) {
    if (!(await identity(this.db, sessionOf(ctx))).admin) throw new ForbiddenException();
    return true;
  }
}

export function workspaceActor(session: string, slug: string, platform = false) {
  return async (tx: Tx) => {
    const account = await identity(tx, session);
    if (platform && !account.admin) throw new ForbiddenException();
    const [tenant] = await tx.$queryRaw<{ id: number }[]>`
     SELECT id FROM public.api_workspaces(${account.id}::integer,${platform}) WHERE slug=${slug}`;
    if (!tenant) throw new NotFoundException();
    return { tenantId: tenant.id, userId: account.id };
  };
}

@Injectable()
export class WorkspaceContext {
  constructor(private readonly db: PrismaClient) {}
  run<T>(session: string, slug: string, writing: boolean, fn: (ctx: ActiveContext) => Promise<T>) {
    return scoped(this.db, workspaceActor(session, slug), writing, async (ctx) => {
      if (ctx.status !== 'ACTIVE' || !ctx.member) throw new NotFoundException();
      return fn({ ...ctx, member: ctx.member });
    });
  }
}
