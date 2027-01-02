import 'reflect-metadata';
import { Catch, HttpException, Module } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter, INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Request, Response, NextFunction } from 'express';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import type { PoolConfig } from 'pg';
import { ZodError } from 'zod';
import { Prisma, PrismaClient } from '../.prisma/client/client';
import { MembershipError } from '../membership';
import { AtGuard, AdminGuard, WorkspaceContext } from './context';
import { Jobs } from './jobs';
import { JobFilesController } from './job-files';
import { AuthController } from './auth';
import { PlatformController, StaffController } from './staff';
import { StudentController } from './public';
import { TestsController } from './resources';

const errors: Record<number, [string, string]> = {
  400: ['INVALID_INPUT', 'Проверьте введённые данные'],
  401: ['UNAUTHORIZED', 'Войдите в систему'],
  403: ['ACCESS_DENIED', 'Доступ запрещён'],
  404: ['NOT_FOUND', 'Объект не найден'],
  409: ['CONFLICT', 'Данные изменились или операция недоступна'],
  500: ['INTERNAL_ERROR', 'Ошибка сервера'],
};
function fail(response: Response, status: number, reason?: string) {
  const [code, message] = errors[status] ?? errors[500];
  response.status(status).json({ success: false, error: { code: reason ?? code, message } });
}

@Catch()
class ApiErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof MembershipError) return fail(res, error.status, error.code);
    if (error instanceof HttpException) return fail(res, error.getStatus());
    if (error instanceof ZodError) return fail(res, 400);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') return fail(res, 404);
      if (['P2002', 'P2003', 'P2014'].includes(error.code)) return fail(res, 409);
    }
    fail(res, 500);
  }
}

@Module({})
class ApiModule {}

export async function createApi(config: PoolConfig) {
  const db = new PrismaClient({ adapter: new PrismaPg(config) });
  const app = await NestFactory.create(
    {
      module: ApiModule,
      controllers: [
        AuthController,
        JobFilesController,
        PlatformController,
        StaffController,
        StudentController,
        TestsController,
      ],
      providers: [
        { provide: PrismaClient, useValue: db },
        { provide: Jobs, useValue: new Jobs(db) },
        AtGuard,
        AdminGuard,
        WorkspaceContext,
        { provide: 'CLOSE_DATABASE', useValue: { onModuleDestroy: () => db.$disconnect() } },
      ],
    },
    { logger: false, abortOnError: false },
  );
  app.setGlobalPrefix('saas');
  app.useGlobalFilters(new ApiErrors());
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.get('x-saas-client') !== '1') return fail(res, 403);
    next();
  });
  return app;
}

export function openapi(app: INestApplication) {
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('SaaS').setVersion('1.2').build(),
  );
  return cleanupOpenApiDoc(doc);
}
