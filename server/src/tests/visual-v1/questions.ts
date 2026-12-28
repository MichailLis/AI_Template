import type { Question, RetiredKeys, VisualV1 } from './schema';
import type { VisualIssue } from './issues';
import { checkUnique } from './issues';

export function checkQuestions(method: VisualV1, retired: RetiredKeys, issues: VisualIssue[]) {
  const checkWeights = (weights: Record<string, number>, path: string) => {
    for (const id of Object.keys(weights)) {
      if (!Object.hasOwn(method.scales, id))
        issues.push({ path: path + '.weights.' + id, reason: 'В версии нет такой шкалы' });
    }
  };
  checkUnique(
    method.questions.map((q) => q.id),
    'questions',
    issues,
    retired.questions,
    '.id',
  );
  method.questions.forEach((q, index) => {
    const path = 'questions[' + index + ']';
    if (q.type !== 'SLIDER') {
      checkUnique(
        q.options.map((o) => o.id),
        path + '.options',
        issues,
        retired.options?.[q.id],
        '.id',
      );
      q.options.forEach((o, i) => checkWeights(o.weights, path + '.options[' + i + ']'));
      if (q.type === 'MULTI_CHOICE' && q.maxChoices > q.options.length)
        issues.push({ path: path + '.maxChoices', reason: 'Лимит больше числа вариантов' });
      return;
    }
    if (q.max <= q.min || (q.max - q.min) % q.step !== 0)
      issues.push({
        path: path + '.max',
        reason: 'Максимум должен быть больше минимума и достижим с указанным шагом',
      });
    const bands = q.bands ?? [];
    bands.forEach((band, i) => {
      const field = path + '.bands[' + i + ']';
      checkWeights(band.weights, field);
      for (const key of ['min', 'max'] as const) {
        const value = band[key];
        if (value < q.min || value > q.max || (value - q.min) % q.step !== 0)
          issues.push({ path: field + '.' + key, reason: 'Граница недостижима на слайдере' });
      }
      if (band.max < band.min)
        issues.push({ path: field + '.max', reason: 'Конец диапазона меньше начала' });
      if (bands.slice(0, i).some((b) => b.min <= band.max && band.min <= b.max))
        issues.push({
          path: field + '.min',
          reason: 'Диапазоны пересекаются, обе границы включены',
        });
    });
  });
}

// Для каждой шкалы нужны только крайние суммы. Перебор комбинаций не требуется.
function contributions(q: Question, scale: string): number[] {
  if (q.type === 'SLIDER') {
    const bands = q.bands ?? [];
    const values = bands.map((b) => b.weights[scale] ?? 0);
    const covered = bands.reduce((n, b) => n + 1 + (b.max - b.min) / q.step, 0);
    if (!q.required || covered < 1 + (q.max - q.min) / q.step) values.push(0);
    return values;
  }
  const values = q.options.map((o) => o.weights[scale] ?? 0);
  if (q.type === 'MULTI_CHOICE') {
    const sorted = [...values].sort((a, b) => a - b);
    const sum = (n: number, v: number) => n + v;
    const lowest = sorted
      .filter((v) => v < 0)
      .slice(0, q.maxChoices)
      .reduce(sum, 0);
    const highest = sorted
      .filter((v) => v > 0)
      .slice(-q.maxChoices)
      .reduce(sum, 0);
    if (lowest < 0) values.push(lowest);
    if (highest > 0) values.push(highest);
  }
  if (!q.required) values.push(0);
  return values;
}

export function baseBounds(method: VisualV1, scale: string) {
  let min = 0;
  let max = 0;
  for (const question of method.questions) {
    const values = contributions(question, scale);
    min += Math.min(...values);
    max += Math.max(...values);
  }
  return { min, max };
}
