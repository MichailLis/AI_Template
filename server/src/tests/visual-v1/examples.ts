import { calculateVisualResult, selectVisualProfile } from './calculation';
import type { VisualIssue } from './issues';
import { checkUnique } from './issues';
import type { VisualV1 } from './schema';

type Scores = Record<string, number>;

export function validateVisualExamples(method: VisualV1): VisualIssue[] {
  const issues: VisualIssue[] = [];
  const questionIds = new Set(method.questions.map((q) => q.id));
  const scales = Object.keys(method.scales);
  const checkScores = (expected: Scores, path: string, actual?: Scores) => {
    for (const id of new Set([...scales, ...Object.keys(expected)])) {
      if (!Object.hasOwn(expected, id) || !Object.hasOwn(method.scales, id))
        issues.push({ path: path + '.' + id, reason: 'Нужны баллы ровно по шкалам этой версии' });
      else if (actual && expected[id] !== actual[id])
        issues.push({ path: path + '.' + id, reason: 'Расчёт по ответам дал ' + actual[id] });
    }
  };
  const checkProfile = (actual: string, expected: string, path: string) => {
    if (actual !== expected)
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
    const result = calculateVisualResult(method, answers);
    const errors = result.ok ? [] : result.errors;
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
    checkScores(expected.base, path + '.expected.base', result.ok ? result.value.base : undefined);
    checkScores(
      expected.scores,
      path + '.expected.scores',
      result.ok ? result.value.scores : undefined,
    );
    if (!result.ok) return;
    const { applied, profile } = result.value;
    for (let i = 0; i < Math.max(applied.length, expected.applied.length); i++) {
      if (applied[i] !== expected.applied[i])
        issues.push({
          path: path + '.expected.applied[' + i + ']',
          reason: 'Список и порядок бонусов не совпадают с расчётом по ответам',
        });
    }
    checkProfile(profile, expected.profile, path + '.expected.profile');
  });
  if (method.profileExample) {
    const { input, expected } = method.profileExample;
    checkScores(input, 'profileExample.input');
    checkProfile(selectVisualProfile(method, input).id, expected, 'profileExample.expected');
  }
  return issues;
}
