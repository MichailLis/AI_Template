import type { AnswerError, Question, VisualV1 } from './schema';

function answerError(q: Question, value: unknown): AnswerError['error'] | undefined {
  if (q.type === 'SLIDER') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'INVALID_TYPE';
    if (value < q.min || value > q.max) return 'OUT_OF_RANGE';
    if ((value - q.min) % q.step !== 0) return 'STEP_MISMATCH';
    return;
  }
  const selected: unknown[] =
    q.type === 'SINGLE_CHOICE' ? [value] : Array.isArray(value) ? value : [];
  if (!selected.length) return 'INVALID_TYPE';
  for (const id of selected) {
    if (typeof id !== 'string') return 'INVALID_TYPE';
  }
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
