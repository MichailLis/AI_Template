import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiResponse } from '@nestjs/swagger';
import { AtGuard, SessionToken, WorkspaceContext } from './context';
import { authorized, record } from './job-scope';
import { resourceId } from './resources/dto';

class JobEvent {
  @ApiProperty() action!: string;
  @ApiProperty() entityId!: string;
  @ApiProperty({ type: Number, nullable: true }) actorMembershipId!: number | null;
  @ApiProperty() createdAt!: string;
}

@Controller('workspaces/:slug')
@UseGuards(AtGuard)
export class JobFilesController {
  constructor(private readonly context: WorkspaceContext) {}

  @Get('jobs/audit')
  @ApiOperation({
    operationId: 'workspaceJobAudit',
    summary: 'Последние события фоновых заданий кабинета',
  })
  @ApiResponse({ status: 200, type: [JobEvent] })
  audit(@SessionToken() session: string, @Param('slug') slug: string) {
    return this.context.run(session, slug, false, async ({ tx, tenantId, member }) => {
      if (member.role !== 'ADMIN') throw new ForbiddenException();
      const rows = await tx.tenantAuditEvent.findMany({
        where: { tenantId, entityType: 'job' },
        select: { action: true, entityId: true, createdAt: true, actorMembershipId: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    });
  }

  @Get('files/:fileId')
  @ApiOperation({
    operationId: 'workspaceDownloadFile',
    summary: 'Скачать свою готовую выгрузку после проверки текущих прав',
  })
  @ApiResponse({ status: 200, schema: { type: 'string', format: 'binary' } })
  async download(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('fileId', resourceId) id: number,
  ) {
    const result = await this.context.run(
      session,
      slug,
      false,
      async ({ tx, tenantId, member }) => {
        const where = { tenantId_id: { tenantId, id } };
        const file = await tx.tenantFile.findUnique({
          where,
          select: { job: true, expiresAt: true, kind: true },
        });
        if (
          !file ||
          file.job.status !== 'COMPLETED' ||
          file.job.requestedByMembershipId !== member.id
        )
          throw new NotFoundException();
        const { job, kind } = file;
        if (!(
          (kind === 'PDF' && job.kind === 'ATTEMPT_PDF') ||
          (kind === 'XLSX' && job.kind === 'LINK_XLSX')
        ))
          throw new NotFoundException();
        if (file.expiresAt && file.expiresAt <= new Date()) throw new NotFoundException();
        if (!(await authorized(tx, job, member, async () => false))) {
          await record(tx, job, 'DENIED');
          return null;
        }
        const { content } = await tx.tenantFile.findUniqueOrThrow({
          where,
          select: { content: true },
        });
        if (!content) throw new NotFoundException();
        await record(tx, job, 'DOWNLOADED');
        return new StreamableFile(content, {
          type:
            kind === 'PDF'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          disposition: 'attachment; filename="report-' + id + '.' + kind.toLowerCase() + '"',
        });
      },
    );
    if (!result) throw new ForbiddenException();
    return result;
  }
}
