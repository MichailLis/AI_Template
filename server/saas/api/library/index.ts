import { Body, Controller, Get, Param, Post, Put, UseGuards, UsePipes } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import { AtGuard, SessionToken, WorkspaceContext } from '../context';
import { resourceId, LinkDto, RevisionDto, TopicDto } from '../resources/dto';
import {
  TemplateDto,
  CopyTemplateDto,
  LibraryTopicDto,
  DraftDto,
  SaveDraftDto,
  MoveLinkDto,
} from './dto';
import * as library from './library';

@ApiTags('Library')
@Controller('workspaces/:slug')
@UseGuards(AtGuard)
@UsePipes(ZodValidationPipe)
export class LibraryController {
  constructor(private readonly workspace: WorkspaceContext) {}

  @Get('templates')
  @ApiOperation({ operationId: 'libraryListTemplates', summary: 'Доступные версии шаблонов' })
  @ApiResponse({ status: 200, type: [TemplateDto] })
  listTemplates(@SessionToken() session: string, @Param('slug') slug: string) {
    return this.workspace.run(session, slug, false, library.listTemplates);
  }

  @Post('templates/copy')
  @ApiOperation({ operationId: 'libraryCopyTemplate', summary: 'Скопировать версию шаблона' })
  @ApiResponse({ status: 201, type: TopicDto })
  copyTemplate(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Body() body: CopyTemplateDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => library.copyTemplate(ctx, body));
  }

  @Get('library/topics')
  @ApiOperation({ operationId: 'libraryListTopics', summary: 'Назначенные тесты и ревизии' })
  @ApiResponse({ status: 200, type: [LibraryTopicDto] })
  listTopics(@SessionToken() session: string, @Param('slug') slug: string) {
    return this.workspace.run(session, slug, false, library.listTopics);
  }

  @Get('topics/:topicId/draft')
  @ApiOperation({ operationId: 'libraryGetDraft', summary: 'Черновик и замечания к публикации' })
  @ApiResponse({ status: 200, type: DraftDto })
  getDraft(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
  ) {
    return this.workspace.run(session, slug, false, (ctx) => library.getDraft(ctx, topicId));
  }

  @Put('topics/:topicId/draft')
  @ApiOperation({ operationId: 'librarySaveDraft', summary: 'Сохранить ревизию черновика' })
  @ApiResponse({ status: 200, type: DraftDto })
  saveDraft(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
    @Body() body: SaveDraftDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => library.saveDraft(ctx, topicId, body));
  }

  @Post('topics/:topicId/publish')
  @ApiOperation({
    operationId: 'libraryPublishDraft',
    summary: 'Опубликовать ревизию и создать следующий черновик',
  })
  @ApiResponse({ status: 201, type: TopicDto })
  publishDraft(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
    @Body() body: RevisionDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      library.publishDraft(ctx, topicId, body),
    );
  }

  @Post('links/:linkId/move')
  @ApiOperation({
    operationId: 'libraryMoveLink',
    summary: 'Перевести ссылку на опубликованную версию',
  })
  @ApiResponse({ status: 201, type: LinkDto })
  moveLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('linkId', resourceId) linkId: number,
    @Body() body: MoveLinkDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => library.moveLink(ctx, linkId, body));
  }
}
