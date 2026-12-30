import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import { AtGuard, SessionToken, WorkspaceContext } from '../context';
import {
  resourceId,
  AttemptDto,
  AttemptsQueryDto,
  CreateLinkDto,
  CreateQuestionDto,
  CreateTopicDto,
  LinkDto,
  QuestionsDto,
  RemovedDto,
  RenameTopicDto,
  RevisionDto,
  TopicDto,
  UpdateLinkDto,
  UpdateQuestionDto,
} from './dto';
import * as topics from './topics';
import * as questions from './questions';
import * as links from './links';
import * as attempts from './attempts';

@ApiTags('Workspace')
@Controller('workspaces/:slug')
@UseGuards(AtGuard)
@UsePipes(ZodValidationPipe)
export class TestsController {
  constructor(private readonly workspace: WorkspaceContext) {}

  @Get('topics')
  @ApiOperation({
    operationId: 'workspaceListTopics',
    summary: 'Список доступных для редактирования тестов',
  })
  @ApiResponse({ status: 200, type: [TopicDto] })
  listTopics(@SessionToken() session: string, @Param('slug') slug: string) {
    return this.workspace.run(session, slug, false, topics.listTopics);
  }

  @Post('topics')
  @ApiOperation({ operationId: 'workspaceCreateTopic', summary: 'Создать тест и первый черновик' })
  @ApiResponse({ status: 201, type: TopicDto })
  createTopic(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Body() body: CreateTopicDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => topics.createTopic(ctx, body));
  }

  @Get('topics/:topicId')
  @ApiOperation({ operationId: 'workspaceGetTopic', summary: 'Карточка теста' })
  @ApiResponse({ status: 200, type: TopicDto })
  getTopic(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
  ) {
    return this.workspace.run(session, slug, false, (ctx) => topics.getTopic(ctx, topicId));
  }

  @Patch('topics/:topicId')
  @ApiOperation({
    operationId: 'workspaceRenameTopic',
    summary: 'Переименовать тест и его черновик',
  })
  @ApiResponse({ status: 200, type: TopicDto })
  renameTopic(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
    @Body() body: RenameTopicDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => topics.changeTopic(ctx, topicId, body));
  }

  @Post('topics/:topicId/archive')
  @ApiOperation({ operationId: 'workspaceArchiveTopic', summary: 'Архивировать тест' })
  @ApiResponse({ status: 201, type: TopicDto })
  archiveTopic(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      topics.changeTopic(ctx, topicId, 'archive'),
    );
  }

  @Post('topics/:topicId/restore')
  @ApiOperation({ operationId: 'workspaceRestoreTopic', summary: 'Восстановить тест из архива' })
  @ApiResponse({ status: 201, type: TopicDto })
  restoreTopic(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      topics.changeTopic(ctx, topicId, 'restore'),
    );
  }

  @Delete('topics/:topicId')
  @ApiOperation({ operationId: 'workspaceDeleteTopic', summary: 'Удалить неопубликованный тест' })
  @ApiResponse({ status: 200, type: RemovedDto })
  deleteTopic(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => topics.deleteTopic(ctx, topicId));
  }

  @Get('topics/:topicId/questions')
  @ApiOperation({
    operationId: 'workspaceListQuestions',
    summary: 'Вопросы черновика и его ревизия',
  })
  @ApiResponse({ status: 200, type: QuestionsDto })
  listQuestions(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
  ) {
    return this.workspace.run(session, slug, false, (ctx) => questions.listQuestions(ctx, topicId));
  }

  @Post('topics/:topicId/questions')
  @ApiOperation({ operationId: 'workspaceCreateQuestion', summary: 'Добавить вопрос в черновик' })
  @ApiResponse({ status: 201, type: QuestionsDto })
  createQuestion(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
    @Body() body: CreateQuestionDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      questions.editQuestions(ctx, topicId, { action: 'CREATE', data: body }),
    );
  }

  @Patch('topics/:topicId/questions/:questionId')
  @ApiOperation({ operationId: 'workspaceUpdateQuestion', summary: 'Изменить вопрос черновика' })
  @ApiResponse({ status: 200, type: QuestionsDto })
  updateQuestion(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
    @Param('questionId', resourceId) questionId: number,
    @Body() body: UpdateQuestionDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      questions.editQuestions(ctx, topicId, { action: 'UPDATE', id: questionId, data: body }),
    );
  }

  @Delete('topics/:topicId/questions/:questionId')
  @ApiOperation({ operationId: 'workspaceDeleteQuestion', summary: 'Удалить вопрос из черновика' })
  @ApiResponse({ status: 200, type: QuestionsDto })
  deleteQuestion(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('topicId', resourceId) topicId: number,
    @Param('questionId', resourceId) questionId: number,
    @Body() body: RevisionDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      questions.editQuestions(ctx, topicId, { action: 'DELETE', id: questionId, data: body }),
    );
  }

  @Get('links')
  @ApiOperation({
    operationId: 'workspaceListLinks',
    summary: 'Список доступных для управления ссылок',
  })
  @ApiResponse({ status: 200, type: [LinkDto] })
  listLinks(@SessionToken() session: string, @Param('slug') slug: string) {
    return this.workspace.run(session, slug, false, links.listLinks);
  }

  @Post('links')
  @ApiOperation({
    operationId: 'workspaceCreateLink',
    summary: 'Выпустить ссылку на опубликованную версию теста',
  })
  @ApiResponse({ status: 201, type: LinkDto })
  createLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Body() body: CreateLinkDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => links.createLink(ctx, body.topicId));
  }

  @Get('links/:linkId')
  @ApiOperation({ operationId: 'workspaceGetLink', summary: 'Параметры ссылки' })
  @ApiResponse({ status: 200, type: LinkDto })
  getLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('linkId', resourceId) linkId: number,
  ) {
    return this.workspace.run(session, slug, false, (ctx) => links.getLink(ctx, linkId));
  }

  @Patch('links/:linkId')
  @ApiOperation({ operationId: 'workspaceUpdateLink', summary: 'Включить или отключить ссылку' })
  @ApiResponse({ status: 200, type: LinkDto })
  updateLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('linkId', resourceId) linkId: number,
    @Body() body: UpdateLinkDto,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => links.changeLink(ctx, linkId, body));
  }

  @Post('links/:linkId/archive')
  @ApiOperation({ operationId: 'workspaceArchiveLink', summary: 'Архивировать ссылку' })
  @ApiResponse({ status: 201, type: LinkDto })
  archiveLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('linkId', resourceId) linkId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      links.changeLink(ctx, linkId, 'archive'),
    );
  }

  @Post('links/:linkId/restore')
  @ApiOperation({ operationId: 'workspaceRestoreLink', summary: 'Восстановить ссылку из архива' })
  @ApiResponse({ status: 201, type: LinkDto })
  restoreLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('linkId', resourceId) linkId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) =>
      links.changeLink(ctx, linkId, 'restore'),
    );
  }

  @Delete('links/:linkId')
  @ApiOperation({ operationId: 'workspaceDeleteLink', summary: 'Удалить ссылку без попыток' })
  @ApiResponse({ status: 200, type: RemovedDto })
  deleteLink(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('linkId', resourceId) linkId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => links.deleteLink(ctx, linkId));
  }

  @Get('attempts')
  @ApiOperation({ operationId: 'workspaceListAttempts', summary: 'Попытки по доступным ссылкам' })
  @ApiResponse({ status: 200, type: [AttemptDto] })
  listAttempts(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Query() query: AttemptsQueryDto,
  ) {
    return this.workspace.run(session, slug, false, (ctx) =>
      attempts.listAttempts(ctx, query.linkId),
    );
  }

  @Get('attempts/:attemptId')
  @ApiOperation({ operationId: 'workspaceGetAttempt', summary: 'Карточка попытки' })
  @ApiResponse({ status: 200, type: AttemptDto })
  getAttempt(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('attemptId', resourceId) attemptId: number,
  ) {
    return this.workspace.run(session, slug, false, (ctx) => attempts.getAttempt(ctx, attemptId));
  }

  @Get('attempts/:attemptId/history')
  @ApiOperation({
    operationId: 'workspaceAttemptHistory',
    summary: 'История попыток участника по этой ссылке',
  })
  @ApiResponse({ status: 200, type: [AttemptDto] })
  attemptHistory(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('attemptId', resourceId) attemptId: number,
  ) {
    return this.workspace.run(session, slug, false, (ctx) => attempts.history(ctx, attemptId));
  }

  @Delete('attempts/:attemptId')
  @ApiOperation({
    operationId: 'workspaceDeleteAttempt',
    summary: 'Удалить попытку от имени администратора кабинета',
  })
  @ApiResponse({ status: 200, type: RemovedDto })
  deleteAttempt(
    @SessionToken() session: string,
    @Param('slug') slug: string,
    @Param('attemptId', resourceId) attemptId: number,
  ) {
    return this.workspace.run(session, slug, true, (ctx) => attempts.deleteAttempt(ctx, attemptId));
  }
}
