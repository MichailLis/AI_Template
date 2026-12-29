import { z } from 'zod';

import { validateVisualExamples } from './examples';
import { checkDocument, describeIssues } from './issues';
import type { VisualIssue } from './issues';
import { validateReferences } from './rules';
import { visualV1Schema } from './schema';
import type { RetiredKeys, VisualV1 } from './schema';

export type { VisualIssue } from './issues';
export type { AnswerError, Condition, Question, RetiredKeys, VisualV1 } from './schema';
export { validateVisualAnswers } from './answers';
export { calculateVisualResult, selectVisualProfile } from './calculation';
export type { VisualResult } from './calculation';
export { validateVisualExamples } from './examples';

type Validation = { ok: true; value: VisualV1; issues: [] } | { ok: false; issues: VisualIssue[] };

function parseStructure(input: unknown, retired: RetiredKeys): Validation {
  const parsed = visualV1Schema.safeParse(input, { error: z.locales.ru().localeError });
  if (!parsed.success) return { ok: false, issues: describeIssues(parsed.error.issues) };
  const issues = validateReferences(parsed.data, retired);
  return issues.length ? { ok: false, issues } : { ok: true, value: parsed.data, issues: [] };
}

export function validateVisualStructure(input: unknown, retired: RetiredKeys = {}): Validation {
  const error = checkDocument(input);
  return error ? { ok: false, issues: [error] } : parseStructure(input, retired);
}

export function inspectVisualDraft(input: unknown, retired: RetiredKeys = {}) {
  const error = checkDocument(input);
  if (error) return { canSave: false as const, issues: [error] };
  const structure = parseStructure(input, retired);
  const issues = structure.ok ? validateVisualExamples(structure.value) : structure.issues;
  const publication: Validation = issues.length ? { ok: false, issues } : structure;
  return { canSave: true as const, draft: input, publication };
}

export function validateVisualPublication(input: unknown, retired: RetiredKeys = {}): Validation {
  const review = inspectVisualDraft(input, retired);
  return review.canSave ? review.publication : { ok: false, issues: review.issues };
}
