import type { AnswerError, Question, VisualV1 } from './schema';
import type { VisualIssue } from './issues';
import { checkUnique } from './issues';

function answerError(q: Question, value: unknown): AnswerError['error'] | undefined {
  if (q.type === 'SLIDER') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'INVALID_TYPE';
    if (value < q.min || value > q.max) return 'OUT_OF_RANGE';
    if ((value - q.min) % q.step !== 0) return 'STEP_MISMATCH';
    return;
  }
  const selected: unknown[] =
    q.type === 'SINGLE_CHOICE' ? [value] : Array.isArray(value) ? value : [];
  if (!selected.length || selected.some((v) => typeof v !== 'string')) return 'INVALID_TYPE';
  if (selected.some((v) => !q.options.some((o) => o.id === v))) return 'UNKNOWN_OPTION';
  if (new Set(selected).size !== selected.length) return 'DUPLICATE_OPTION';
  if (q.type === 'MULTI_CHOICE' && selected.length > q.maxChoices) return 'TOO_MANY_CHOICES';
}

export function validateVisualAnswers(
  method: VisualV1,
  answers: Record<string, unknown>,
): AnswerError[] {
  const errors: AnswerError[] = [];
  for (const q of method.questions) {
    if (!Object.hasOwn(answers, q.id)) {
      if (q.required) errors.push({ field: q.id, error: 'REQUIRED' });
      continue;
    }
    const error = answerError(q, answers[q.id]);
    if (error) errors.push({ field: q.id, error });
  }
  const known = new Set(method.questions.map((q) => q.id));
  for (const field of Object.keys(answers)) {
    if (!known.has(field)) errors.push({ field, error: 'UNKNOWN_QUESTION' });
  }
  return errors;
}

export function selectVisualProfile(method: VisualV1, scores: Record<string, number>) {
  return method.profiles.find((p) => {
    if ('fallback' in p) return true;
    const { total, otherTotal, op } = p.when;
    const a = scores[total];
    const b = scores[otherTotal];
    return op === 'gt' ? a > b : op === 'lt' ? a < b : a === b;
  })!;
}

// Проверяем согласованность эталона, не подменяя вычислитель D1.
// В частности, вход специально может быть некорректен, как в R04.
export function validateVisualExamples(method: VisualV1): VisualIssue[] {
  const issues: VisualIssue[] = [];
  const questionIds = new Set(method.questions.map((q) => q.id));
  const scales = Object.keys(method.scales);
  const checkScores = (scores: Record<string, number>, path: string) => {
    for (const id of new Set([...scales, ...Object.keys(scores)])) {
      if (!Object.hasOwn(scores, id) || !Object.hasOwn(method.scales, id))
        issues.push({ path: path + '.' + id, reason: 'Нужны баллы ровно по шкалам этой версии' });
    }
  };
  const checkProfile = (scores: Record<string, number>, id: string, path: string) => {
    if (selectVisualProfile(method, scores).id !== id)
      issues.push({ path, reason: 'Карточка не соответствует приоритету правил и итогам' });
  };
  checkUnique(
    method.examples.map((e) => e.id),
    'examples',
    issues,
    [],
    '.id',
  );
  method.examples.forEach(({ answers, expected }, index) => {
    const path = 'examples[' + index + ']';
    const errors = validateVisualAnswers(method, answers);
    if ('error' in expected) {
      for (const error of errors) {
        if (error.error === 'UNKNOWN_QUESTION')
          issues.push({
            path: path + '.answers.' + error.field,
            reason: 'В версии нет такого вопроса',
          });
      }
      if (errors.length !== 1 || errors[0].error !== expected.error)
        issues.push({
          path: path + '.expected.error',
          reason: 'Ввод должен давать ровно указанную ошибку',
        });
      if (!questionIds.has(expected.field) || errors[0]?.field !== expected.field)
        issues.push({
          path: path + '.expected.field',
          reason: 'Ошибка ожидается у другого вопроса',
        });
      return;
    }
    for (const error of errors)
      issues.push({
        path: path + '.answers.' + error.field,
        reason: 'Недопустимый ответ (' + error.error + ')',
      });
    checkScores(expected.base, path + '.expected.base');
    checkScores(expected.scores, path + '.expected.scores');
    const totals = { ...expected.base };
    const chains = new Set<string>();
    let last = -1;
    expected.applied.forEach((id, i) => {
      const position = method.bonuses.findIndex((rule) => rule.id === id);
      const rule = method.bonuses[position];
      if (!rule || position <= last || (rule.chain && chains.has(rule.chain))) {
        issues.push({
          path: path + '.expected.applied[' + i + ']',
          reason: 'Нужны существующие бонусы по порядку, не более одного из цепочки',
        });
        return;
      }
      last = position;
      if (rule.chain) chains.add(rule.chain);
      totals[rule.then.scale] += rule.then.add;
    });
    for (const key of scales) {
      if (totals[key] !== expected.scores[key])
        issues.push({
          path: path + '.expected.scores.' + key,
          reason: 'Итог не равен базе с указанными бонусами',
        });
    }
    checkProfile(expected.scores, expected.profile, path + '.expected.profile');
  });
  if (method.profileExample) {
    const { input, expected } = method.profileExample;
    checkScores(input, 'profileExample.input');
    checkProfile(input, expected, 'profileExample.expected');
  }
  return issues;
}
