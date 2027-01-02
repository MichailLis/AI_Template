import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { defaultSettings } from '../resources/questions';
import type { Prisma } from '../../.prisma/client/client';
import type { ActiveContext } from '../context';
import { inspectVisualDraft, validateVisualPublication } from '../../../src/tests/visual-v1';
import type { VisualV1 } from '../../../src/tests/visual-v1';
import type { DraftDto, SaveDraftDto } from './dto';

export function loadVersion({ tx, tenantId }: ActiveContext, id: number) {
  return tx.testTopicVersion.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id } },
    select: {
      title: true,
      description: true,
      versionNumber: true,
      revision: true,
      analysisPromptVersionId: true,
      scoringKind: true,
      scoringConfig: true,
      topic: { select: { id: true, sourceTemplateVersionId: true, publishedVersionId: true } },
      questions: {
        orderBy: { order: 'asc' },
        select: {
          key: true,
          type: true,
          title: true,
          description: true,
          required: true,
          settings: true,
          options: {
            orderBy: { order: 'asc' },
            select: { key: true, label: true, value: true, weight: true },
          },
          sliderBands: {
            orderBy: { order: 'asc' },
            select: { minValue: true, maxValue: true, label: true, weight: true },
          },
        },
      },
    },
  });
}
type Version = Awaited<ReturnType<typeof loadVersion>>;
type Questions = Version['questions'];
type Weights = Record<string, Record<string, Record<string, number>>>;

export function fromVisual({ questions, title, ...rules }: VisualV1) {
  const weights: Weights = {};
  const rows: Questions = questions.map((q) => {
    const { id: key, type, title, required } = q;
    if (type !== 'SLIDER')
      weights[key] = Object.fromEntries(q.options.map((o) => [o.id, o.weights]));
    return {
      key,
      type,
      title,
      required,
      description: null,
      settings:
        type === 'SLIDER'
          ? { min: q.min, max: q.max, step: q.step, ...(q.bands ? { bands: q.bands } : {}) }
          : type === 'MULTI_CHOICE'
            ? { maxChoices: q.maxChoices }
            : null,
      options:
        type === 'SLIDER'
          ? []
          : q.options.map((o) => ({ key: o.id, value: o.id, label: o.label, weight: 0 })),
      sliderBands:
        type === 'SLIDER'
          ? (q.bands ?? []).map((b) => ({ minValue: b.min, maxValue: b.max, label: '', weight: 0 }))
          : [],
    };
  });
  return {
    title,
    rows,
    scoringConfig: z.record(z.string(), z.json()).parse({ ...rules, weights }),
  };
}

function object(value: Prisma.JsonValue) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function review(v: Version, publishing: boolean) {
  if (v.scoringKind === 'VISUAL_V1') {
    const { weights, ...rules } = object(v.scoringConfig);
    const table = object(weights ?? null);
    const questions = v.questions.map(({ key: id, type, required, title, settings, options }) => {
      const byOption = object(table[id] ?? null);
      return {
        id,
        type,
        title,
        required,
        ...object(settings),
        ...(type === 'SLIDER'
          ? {}
          : {
              options: options.map(({ key, label }) => ({
                id: key,
                label,
                weights: byOption[key] ?? {},
              })),
            }),
      };
    });
    const document = { ...rules, title: v.title, questions };
    if (publishing) return validateVisualPublication(document).issues;
    const inspected = inspectVisualDraft(document);
    if (!inspected.canSave) throw new BadRequestException();
    return inspected.publication.issues;
  }
  if (v.scoringKind !== 'DEFAULT')
    return [{ path: '$', reason: 'Для методики требуется специальная проверка' }];
  if (!v.questions.length) return [{ path: 'questions', reason: 'Добавьте хотя бы один вопрос' }];
  return v.questions.flatMap((q, i) => {
    const choice = q.type === 'SINGLE_CHOICE' || q.type === 'MULTI_CHOICE';
    return (choice ? q.options.length < 2 : q.options.length !== 0)
      ? [
          {
            path: 'questions[' + i + '].options',
            reason: choice ? 'Добавьте хотя бы два варианта' : 'Варианты недоступны',
          },
        ]
      : [];
  });
}

export function checkedQuestions(version: Version) {
  if (review(version, true).length) throw new BadRequestException();
  return version.questions;
}

export function view(versionId: number, v: Version): DraftDto {
  const { id: topicId, sourceTemplateVersionId, publishedVersionId } = v.topic;
  return {
    versionId,
    topicId,
    sourceTemplateVersionId,
    publishedVersionId,
    title: v.title,
    versionNumber: v.versionNumber,
    revision: v.revision,
    visual: v.scoringKind === 'VISUAL_V1',
    issues: review(v, false),
    questions: v.questions.map(({ key, type, title, required, options }) => ({
      key,
      type,
      title,
      required,
      options: options.map(({ key, label }) => ({ key, label })),
    })),
  };
}

// Incoming keys must still belong to this exact draft and parent. New rows always get server keys.
function take<T>(rows: Map<string, T>, key?: string) {
  if (key === undefined) return;
  const row = rows.get(key);
  if (!row) throw new BadRequestException();
  rows.delete(key);
  return row;
}
export function merge(previous: Questions, changes: SaveDraftDto['questions']) {
  const existing = new Map(previous.map((q) => [q.key, q]));
  const rows: Questions = changes.map((q) => {
    const old = take(existing, q.key);
    if (old && old.type !== q.type) throw new BadRequestException();
    if ((q.type === 'OPEN_TEXT' || q.type === 'SLIDER') && q.options.length)
      throw new BadRequestException();
    const options = new Map(old?.options.map((o) => [o.key, o]));
    return {
      key: old?.key ?? 'q' + randomUUID(),
      title: q.title,
      type: q.type,
      required: q.required,
      description: old?.description ?? null,
      settings: old?.settings ?? defaultSettings(q.type, q.options.length) ?? null,
      sliderBands: old?.sliderBands ?? [],
      options: q.options.map(({ key, label }) => {
        const option = take(options, key);
        const id = option?.key ?? 'o' + randomUUID();
        return { key: id, label, value: option?.value ?? id, weight: option?.weight ?? 0 };
      }),
    };
  });
  return { rows, removedKeys: [...existing.keys()] };
}

export async function insertQuestions(
  { tenantId, tx }: ActiveContext,
  versionId: number,
  rows: Questions,
) {
  if (!rows.length) return;
  const parent = { tenantId, versionId };
  const created = await tx.testQuestion.createManyAndReturn({
    data: rows.map(({ key, type, title, required, description, settings }, i) => ({
      ...parent,
      key,
      type,
      title,
      required,
      description,
      settings: settings ?? undefined,
      order: i + 1,
    })),
    select: { id: true, key: true },
  });
  const ids = new Map(created.map((q) => [q.key, q.id]));
  const options = rows.flatMap((q) =>
    q.options.map((o, i) => ({ ...parent, questionId: ids.get(q.key)!, ...o, order: i + 1 })),
  );
  const bands = rows.flatMap((q) =>
    q.sliderBands.map((b, i) => ({ ...parent, questionId: ids.get(q.key)!, ...b, order: i + 1 })),
  );
  if (options.length) await tx.testQuestionOption.createMany({ data: options });
  if (bands.length) await tx.testQuestionSliderBand.createMany({ data: bands });
}
