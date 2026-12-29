import { validateVisualAnswers } from './answers';
import type { AnswerError, Condition, VisualV1 } from './schema';

type Scores = Record<string, number>;
type Answers = Readonly<Record<string, unknown>>;
export type VisualResult = { base: Scores; applied: string[]; scores: Scores; profile: string };

function isAnswerMap(input: unknown): input is Answers {
  return (
    typeof input === 'object' &&
    input !== null &&
    (Object.getPrototypeOf(input) === Object.prototype || Object.getPrototypeOf(input) === null)
  );
}

function selected(answer: unknown, option: string): boolean {
  return Array.isArray(answer) ? answer.includes(option) : answer === option;
}

function calculateBase(method: VisualV1, answers: Answers): Scores {
  const base: Scores = Object.fromEntries(Object.keys(method.scales).map((id) => [id, 0]));
  const add = (weights: Scores) => {
    for (const [scale, weight] of Object.entries(weights)) base[scale] += weight;
  };
  for (const q of method.questions) {
    const answer = answers[q.id];
    if (q.type === 'SLIDER') {
      if (typeof answer !== 'number') continue;
      const band = q.bands?.find(({ min, max }) => min <= answer && answer <= max);
      if (band) add(band.weights);
    } else {
      for (const option of q.options) {
        if (selected(answer, option.id)) add(option.weights);
      }
    }
  }
  return base;
}

function matches(condition: Condition, base: Scores, answers: Answers): boolean {
  if ('all' in condition) return condition.all.every((child) => matches(child, base, answers));
  if ('any' in condition) return condition.any.some((child) => matches(child, base, answers));
  if (condition.op === 'selected') return selected(answers[condition.answer], condition.option);

  const actual = 'base' in condition ? base[condition.base] : answers[condition.answer];
  if (typeof actual !== 'number') return false;
  switch (condition.op) {
    case 'eq':
      return actual === condition.value;
    case 'gt':
      return actual > condition.value;
    case 'gte':
      return actual >= condition.value;
    case 'lt':
      return actual < condition.value;
    case 'lte':
      return actual <= condition.value;
  }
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

// Снимок уже прошёл validateVisualStructure. Ответы проверяем до начисления любых баллов.
export function calculateVisualResult(
  method: VisualV1,
  answers: unknown,
): { ok: true; value: VisualResult } | { ok: false; errors: AnswerError[] } {
  if (!isAnswerMap(answers)) return { ok: false, errors: [{ field: '$', error: 'INVALID_TYPE' }] };
  const errors = validateVisualAnswers(method, answers);
  if (errors.length) return { ok: false, errors };

  const base = calculateBase(method, answers);
  const scores = { ...base };
  const applied: string[] = [];
  const chains = new Set<string>();
  for (const rule of method.bonuses) {
    if (rule.chain && chains.has(rule.chain)) continue;
    if ('when' in rule && !matches(rule.when, base, answers)) continue;
    if (rule.chain) chains.add(rule.chain);
    applied.push(rule.id);
    scores[rule.then.scale] += rule.then.add;
  }
  const profile = selectVisualProfile(method, scores).id;
  return { ok: true, value: { base, applied, scores, profile } };
}
