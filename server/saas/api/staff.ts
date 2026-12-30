import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PrismaClient } from '../.prisma/client/client';
import { Memberships } from '../membership';
import { grants } from '../membership/store';
import {
  AdminGuard,
  AtGuard,
  identity,
  SessionToken,
  workspaceActor,
  WorkspaceContext,
} from './context';
import {
  ChangeInput,
  InitialInput,
  InvitationInput,
  PlatformWorkspace,
  ResultDto,
  StaffDto,
  TokenDto,
} from './dto';

const initial = z.strictObject({ email: z.email().max(254) });
const expires = () => new Date(Date.now() + 24 * 60 * 60 * 1000);

@UseGuards(AtGuard, AdminGuard)
@Controller('admin/platform/workspaces')
export class PlatformController {
  constructor(private readonly db: PrismaClient) {}
  @Get()
  @ApiOperation({
    operationId: 'platformRegistry',
    summary: 'Реестр кабинетов без данных сотрудников и учеников',
  })
  @ApiResponse({ status: 200, type: [PlatformWorkspace] })
  list(@SessionToken() session: string) {
    return this.db.$transaction(async (tx) => {
      const account = await identity(tx, session);
      return tx.$queryRaw<
        PlatformWorkspace[]
      >`SELECT id,slug,name,status FROM public.api_workspaces(${account.id}::integer,true)`;
    });
  }

  @Post(':slug/initial')
  @ApiOperation({ operationId: 'initialInvitation', summary: 'Выдать стартовое приглашение' })
  @ApiResponse({ status: 201, type: TokenDto })
  async invite(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Body() input: InitialInput,
  ) {
    const { token } = await new Memberships(this.db).issueInitial(
      workspaceActor(session, slug, true),
      { ...initial.parse(input), expiresAt: expires() },
    );
    return { token };
  }
}

@ApiTags('Memberships')
@UseGuards(AtGuard)
@Controller('workspaces/:slug')
export class StaffController {
  constructor(
    private readonly db: PrismaClient,
    private readonly context: WorkspaceContext,
  ) {}

  @Get('staff')
  @ApiOperation({ operationId: 'workspaceStaff', summary: 'Доступные сотрудники и назначения' })
  @ApiResponse({ status: 200, type: StaffDto })
  staff(@SessionToken() session: string, @Param('slug') slug: string) {
    return this.context.run(
      session,
      slug,
      false,
      async ({ tx, userId, tenantId, member }): Promise<StaffDto> => {
        const admin = member.role === 'ADMIN';
        const members = await tx.$queryRaw<StaffDto['members']>`
      SELECT m.id,c.name,c.email,m.role::text,m.revision,
        ARRAY(SELECT permission::text FROM membership_permissions p WHERE p."tenantId"=m."tenantId" AND p."membershipId"=m.id ORDER BY 1) AS permissions,
        ARRAY(SELECT "topicId" FROM topic_assignments a WHERE a."tenantId"=m."tenantId" AND a."membershipId"=m.id ORDER BY 1) AS topics,
        ARRAY(SELECT "linkId" FROM link_assignments a WHERE a."tenantId"=m."tenantId" AND a."membershipId"=m.id ORDER BY 1) AS links
      FROM public.api_contacts() c JOIN memberships m ON m.id=c.id
      WHERE m."tenantId"=${tenantId} AND m."revokedAt" IS NULL ORDER BY c.name,m.id`;
        const topics = await tx.testTopic.findMany({
          where: { tenantId, ...(admin ? {} : { id: { in: member.topics } }) },
          select: { id: true, title: true },
          orderBy: { id: 'asc' },
        });
        const links = await tx.testPublicLink.findMany({
          where: { tenantId, ...(admin ? {} : { id: { in: member.links } }) },
          select: { id: true, topicId: true, shortCode: true },
          orderBy: { id: 'asc' },
        });
        return {
          userId,
          selfId: member.id,
          members,
          topics,
          links: links.map(({ id, topicId, shortCode }) => ({ id, topicId, title: shortCode })),
        };
      },
    );
  }

  @Post('invitations')
  @ApiOperation({ operationId: 'inviteStaff', summary: 'Пригласить сотрудника' })
  @ApiResponse({ status: 201, type: TokenDto })
  async invite(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Body() input: InvitationInput,
  ) {
    const data = initial.extend({ access: grants }).parse(input);
    const { token } = await new Memberships(this.db).invite(workspaceActor(session, slug), {
      ...data,
      expiresAt: expires(),
    });
    return { token };
  }

  @Patch('members')
  @ApiOperation({ operationId: 'changeStaff', summary: 'Изменить членство с проверкой ревизии' })
  @ApiResponse({ status: 200, type: ResultDto })
  async change(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Body() input: ChangeInput,
  ) {
    await new Memberships(this.db).change(workspaceActor(session, slug), input);
    return { success: true };
  }
}
