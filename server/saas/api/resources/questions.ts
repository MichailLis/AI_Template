import { ConflictException } from '@nestjs/common';
import { audit } from '../../membership/store';
import type { ActiveContext } from '../context';
import type { CreateQuestionDto, UpdateQuestionDto, RevisionDto, QuestionsDto } from './dto';
import { draft, editDraft } from './topics';

export function defaultSettings(type: CreateQuestionDto['type'], optionCount: number) {
  if (type === 'SLIDER') return { min: 0, max: 10, step: 1 };
  if (type === 'MULTI_CHOICE' && optionCount > 0) return { maxChoices: optionCount };
  return undefined;
}

function questions(ctx: ActiveContext, versionId: number) {
  return ctx.tx.testQuestion.findMany({
    where: { tenantId: ctx.tenantId, versionId },
    orderBy: { order: 'asc' },
    select: { id: true, key: true, type: true, title: true, required: true },
  });
}

export async function listQuestions(ctx: ActiveContext, topicId: number): Promise<QuestionsDto> {
  const { version } = await draft(ctx, topicId);
  return { revision: version.revision, questions: await questions(ctx, version.id) };
}

type Edit =
  | { action: 'CREATE'; data: CreateQuestionDto }
  | { action: 'UPDATE'; id: number; data: UpdateQuestionDto }
  | { action: 'DELETE'; id: number; data: RevisionDto };

export async function editQuestions(ctx: ActiveContext, topicId: number, edit: Edit) {
  const { tenantId, tx } = ctx;
  const revision = edit.data.revision;
  const versionId = await editDraft(ctx, topicId, revision);
  const scope = { tenantId, versionId };
  let questionId: number;
  const removedKeys: string[] = [];
  if (edit.action === 'CREATE') {
    const { key, title, type, required } = edit.data;
    const retired = await tx.tenantAuditEvent.findFirst({
      where: {
        tenantId,
        entityType: 'topic',
        entityId: String(topicId),
        changes: { path: ['removedKeys'], array_contains: [key] },
      },
      select: { id: true },
    });
    if (retired) throw new ConflictException('RETIRED_KEY');
    const { _max } = await tx.testQuestion.aggregate({ where: scope, _max: { order: true } });
    const row = await tx.testQuestion.create({
      data: {
        ...scope,
        key,
        title,
        type,
        required,
        settings: defaultSettings(type, 0),
        order: (_max.order ?? 0) + 1,
      },
      select: { id: true },
    });
    questionId = row.id;
  } else {
    questionId = edit.id;
    const where = { tenantId_versionId_id: { ...scope, id: questionId } };
    if (edit.action === 'DELETE')
      removedKeys.push((await tx.testQuestion.delete({ where, select: { key: true } })).key);
    else {
      const { title, required } = edit.data;
      await tx.testQuestion.update({ where, data: { title, required } });
    }
  }
  await audit(
    ctx,
    'TOPIC_QUESTION_' + edit.action,
    topicId,
    { versionId, questionId, removedKeys },
    'topic',
  );
  return { revision: revision + 1, questions: await questions(ctx, versionId) };
}
