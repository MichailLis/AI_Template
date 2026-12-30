import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';
import { PrismaClient } from '../.prisma/client/client';
import { PublicAttempt, PublicEntry, TokenDto } from './dto';

@Controller('t/:code')
export class StudentController {
  constructor(private readonly db: PrismaClient) {}

  @Get()
  @ApiOperation({ operationId: 'publicLink', summary: 'Заголовок опубликованного теста' })
  @ApiResponse({ status: 200, type: PublicEntry })
  entry(@Param('code') code: string) {
    return this.lookup(code);
  }

  @Post('resume')
  @HttpCode(200)
  @ApiOperation({ operationId: 'publicAttempt', summary: 'Состояние попытки по коду и токену' })
  @ApiResponse({ status: 200, type: PublicAttempt })
  resume(@Param('code') code: string, @Body() input: TokenDto) {
    return this.lookup(
      code,
      z.strictObject({ token: z.string().min(1).max(512) }).parse(input).token,
    );
  }

  private lookup(code: string, token?: string) {
    return this.db.$transaction(
      async (tx) => {
        const [route] = await tx.$queryRaw<
          { id: number | null }[]
        >`SELECT public.api_link(${code}) AS id`;
        if (!route.id) throw new NotFoundException();
        const tenantId = route.id;
        await tx.$queryRaw`SELECT set_config('app.tenant_id',${String(tenantId)},true)`;
        const now = new Date();
        const link = await tx.testPublicLink.findFirst({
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
          select: { id: true, currentVersion: { select: { title: true } } },
        });
        if (!link) throw new NotFoundException();
        if (!token) return { title: link.currentVersion.title };
        const attempt = await tx.testStudentAttempt.findFirst({
          where: {
            tenantId,
            linkId: link.id,
            resumeToken: token,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          select: { status: true, version: { select: { title: true, versionNumber: true } } },
        });
        if (!attempt) throw new NotFoundException();
        return { ...attempt.version, status: attempt.status };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
