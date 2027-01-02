import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UsePipes,
} from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import { PrismaClient } from '../.prisma/client/client';
import { PublicAttempt, PublicEntry } from './dto';
import { attemptWhere, withLink } from './student/context';
import {
  FinishStudentDto,
  SaveStudentDto,
  StartStudentDto,
  StudentAccessDto,
  StudentConsentDto,
  StudentProgressDto,
  StudentSessionDto,
  StudentStartedDto,
} from './student/dto';
import { consent, resume, save, start } from './student/session';

@Controller('t/:code')
@UsePipes(ZodValidationPipe)
export class StudentController {
  constructor(private readonly db: PrismaClient) {}

  @Get()
  @ApiOperation({ operationId: 'publicLink', summary: 'Заголовок опубликованного теста' })
  @ApiResponse({ status: 200, type: PublicEntry })
  entry(@Param('code') code: string) {
    return withLink(this.db, code, async ({ link }) => ({ title: link.currentVersion.title }));
  }

  @Post('resume')
  @HttpCode(200)
  @ApiOperation({ operationId: 'publicAttempt', summary: 'Состояние попытки по коду и токену' })
  @ApiResponse({ status: 200, type: PublicAttempt })
  resume(@Param('code') code: string, @Body() input: StudentAccessDto) {
    return withLink(this.db, code, async (ctx) => {
      if (!ctx.link.allowResume) throw new NotFoundException();
      const attempt = await ctx.tx.testStudentAttempt.findFirstOrThrow({
        where: attemptWhere(ctx, input.token),
        select: { status: true, version: { select: { title: true, versionNumber: true } } },
      });
      return { ...attempt.version, status: attempt.status };
    });
  }

  @Get('consent')
  @ApiOperation({ operationId: 'publicConsent', summary: 'Согласие для текущей версии теста' })
  @ApiResponse({ status: 200, type: StudentConsentDto })
  consent(@Param('code') code: string) {
    return withLink(this.db, code, consent);
  }

  @Post('start')
  @HttpCode(200)
  @ApiOperation({ operationId: 'publicStart', summary: 'Начать попытку после согласия' })
  @ApiResponse({ status: 200, type: StudentStartedDto })
  start(@Param('code') code: string, @Body() input: StartStudentDto) {
    return withLink(this.db, code, (ctx) => start(ctx, input));
  }

  @Post('session')
  @HttpCode(200)
  @ApiOperation({ operationId: 'publicSession', summary: 'Вопросы и ответы начатой попытки' })
  @ApiResponse({ status: 200, type: StudentSessionDto })
  session(@Param('code') code: string, @Body() input: StudentAccessDto) {
    return withLink(this.db, code, (ctx) => resume(ctx, input.token));
  }

  @Post('save')
  @HttpCode(200)
  @ApiOperation({ operationId: 'publicSave', summary: 'Сохранить изменённые ответы' })
  @ApiResponse({ status: 200, type: StudentProgressDto })
  save(@Param('code') code: string, @Body() input: SaveStudentDto) {
    return withLink(this.db, code, (ctx) => save(ctx, input));
  }

  @Post('finish')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'publicFinish',
    summary: 'Завершить попытку с сохранёнными ответами',
  })
  @ApiResponse({ status: 200, type: StudentProgressDto })
  finish(@Param('code') code: string, @Body() input: FinishStudentDto) {
    return withLink(this.db, code, (ctx) => save(ctx, input));
  }
}
