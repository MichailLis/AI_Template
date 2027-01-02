import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../.prisma/client/client';
import type { Answer } from './dto';

export const questionSelection = {
  orderBy: { order: 'asc' },
  select: {
    id: true,
    key: true,
    title: true,
    type: true,
    required: true,
    settings: true,
    options: { orderBy: { order: 'asc' }, select: { key: true, label: true } },
  },
} as const;
type Question = Prisma.TestQuestionGetPayload<typeof questionSelection>;
const slider = z.object({ min: z.int32(), max: z.int32(), step: z.int32().positive() });
const multiple = z.object({ maxChoices: z.int32().positive() });

export function presentQuestion(question: Question) {
  const { key, title, type, required, options, settings } = question;
  const fields = { key, title, type, required, options };
  if (type === 'SLIDER') return { ...fields, ...slider.parse(settings) };
  if (type === 'MULTI_CHOICE') return { ...fields, ...multiple.parse(settings) };
  return fields;
}

function valid(question: Question, { text, choices, number }: Answer) {
  if (question.type === 'OPEN_TEXT') return text !== undefined && !choices && number === undefined;
  if (question.type === 'SLIDER') {
    const { min, max, step } = slider.parse(question.settings);
    return (
      !text &&
      !choices &&
      number !== undefined &&
      number >= min &&
      number <= max &&
      (number - min) % step === 0
    );
  }
  const max = question.type === 'SINGLE_CHOICE' ? 1 : multiple.parse(question.settings).maxChoices;
  const options = new Set(question.options.map((o) => o.key));
  return (
    !text &&
    number === undefined &&
    choices &&
    choices.length <= max &&
    new Set(choices).size === choices.length &&
    choices.every((key) => options.has(key))
  );
}

export function answerRows(questions: Question[], answers: Answer[]) {
  const remaining = new Map(questions.map((q) => [q.key, q]));
  return answers.map((value) => {
    const q = remaining.get(value.questionKey);
    const cleared =
      value.text === undefined && value.choices === undefined && value.number === undefined;
    if (!q || (!cleared && !valid(q, value))) throw new BadRequestException();
    remaining.delete(q.key);
    return {
      questionId: q.id,
      questionTitleSnapshot: q.title,
      questionTypeSnapshot: q.type,
      answerPayload: cleared ? null : value,
    };
  });
}
