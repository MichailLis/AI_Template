import { randomBytes } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { verify } from 'argon2';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaClient } from '../.prisma/client/client';
import { Memberships } from '../membership';
import { AtGuard, cookieName, digest, identity, SessionToken } from './context';
import { Accepted, LoginInput, ResultDto, TokenDto, WorkspaceList } from './dto';

const cookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/saas',
} as const;

@ApiTags('Memberships')
@Controller('auth')
export class AuthController {
  constructor(private readonly db: PrismaClient) {}

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ operationId: 'workspaceLogin', summary: 'Войти в кабинеты' })
  @ApiResponse({ status: 200, type: ResultDto })
  async login(@Body() input: LoginInput, @Res({ passthrough: true }) res: Response) {
    const { email, password } = z
      .strictObject({ email: z.email().max(254), password: z.string().min(1).max(1024) })
      .parse(input);
    const [account] = await this.db.$queryRaw<
      { id: number; verifier: string }[]
    >`SELECT * FROM public.api_login(${email})`;
    if (!account || !(await verify(account.verifier, password))) throw new UnauthorizedException();
    const token = randomBytes(32).toString('hex');
    const [created] = await this.db.$queryRaw<
      { id: number | null }[]
    >`SELECT public.api_start(${account.id}::integer,${account.verifier},${digest(token)}) AS id`;
    if (!created.id) throw new UnauthorizedException();
    res.cookie(cookieName, token, { ...cookie, maxAge: 8 * 60 * 60 * 1000 });
    return { success: true };
  }

  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ operationId: 'workspaceLogout', summary: 'Завершить сеанс кабинетов' })
  @ApiResponse({ status: 200, type: ResultDto })
  async logout(@SessionToken() session: string, @Res({ passthrough: true }) res: Response) {
    await this.db.$executeRaw`SELECT public.api_logout(${digest(session)})`;
    res.clearCookie(cookieName, cookie);
    return { success: true };
  }

  @Get('workspaces')
  @UseGuards(AtGuard)
  @ApiOperation({ operationId: 'listWorkspaces', summary: 'Мои активные кабинеты' })
  @ApiResponse({ status: 200, type: WorkspaceList })
  list(@SessionToken() session: string) {
    return this.db.$transaction(async (tx) => {
      const { id: userId } = await identity(tx, session);
      const workspaces = await tx.$queryRaw<
        WorkspaceList['workspaces']
      >`SELECT id,slug,name,role FROM public.api_workspaces(${userId}::integer,false)`;
      return { userId, workspaces };
    });
  }

  @Post('accept')
  @UseGuards(AtGuard)
  @HttpCode(200)
  @ApiOperation({ operationId: 'acceptInvitation', summary: 'Принять адресное приглашение' })
  @ApiResponse({ status: 200, type: Accepted })
  async accept(@SessionToken() session: string, @Body() input: TokenDto) {
    const { token } = z.strictObject({ token: z.string().regex(/^[0-9a-f]{64}$/) }).parse(input);
    let slug: string | undefined;
    await new Memberships(this.db).accept(async (tx) => {
      const { id: userId } = await identity(tx, session);
      const [tenant] = await tx.$queryRaw<
        { id: number; slug: string }[]
      >`SELECT * FROM public.api_invitation(${digest(token)})`;
      if (!tenant) throw new NotFoundException();
      slug = tenant.slug;
      return { userId, tenantId: tenant.id };
    }, token);
    return { slug };
  }
}
