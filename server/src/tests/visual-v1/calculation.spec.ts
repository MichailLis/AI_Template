import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  calculateVisualResult,
  inspectVisualDraft,
  selectVisualProfile,
  validateVisualPublication,
  validateVisualStructure,
} from './index';
import type { VisualV1 } from './index';

const fixture = readFileSync(
  resolve(
    __dirname,
    '../../../../docs/superpowers/specs/2026-12-28-saas/project-work.example.json',
  ),
  'utf8',
);
const example = () => JSON.parse(fixture) as VisualV1;

describe('visual-v1 reference method', () => {
  const method = example();
  it.each(method.examples)(
    'reproduces $id, including the negative control',
    ({ answers, expected }) => {
      expect(calculateVisualResult(method, answers)).toStrictEqual(
        'error' in expected ? { ok: false, errors: [expected] } : { ok: true, value: expected },
      );
    },
  );

  // Independent rows from section 10. Only the first pair splits at the Q3 boundary.
  const rows = [
    {
      Q1: 'plan',
      Q2: 'build',
      from: 0,
      to: 6,
      A: 5,
      B: 1,
      applied: [],
      finalA: 5,
      profile: 'design',
    },
    {
      Q1: 'plan',
      Q2: 'build',
      from: 7,
      to: 10,
      A: 5,
      B: 1,
      applied: ['R1'],
      finalA: 7,
      profile: 'design',
    },
    {
      Q1: 'plan',
      Q2: 'test',
      from: 0,
      to: 10,
      A: 3,
      B: 2,
      applied: [],
      finalA: 3,
      profile: 'design',
    },
    {
      Q1: 'check',
      Q2: 'build',
      from: 0,
      to: 10,
      A: 2,
      B: 4,
      applied: [],
      finalA: 2,
      profile: 'review',
    },
    {
      Q1: 'check',
      Q2: 'test',
      from: 0,
      to: 10,
      A: 0,
      B: 5,
      applied: [],
      finalA: 0,
      profile: 'review',
    },
  ];
  const cases = rows.flatMap(({ from, to, ...row }) =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ ...row, Q3: from + i })),
  );
  it.each(cases)('scores $Q1 / $Q2 / $Q3', ({ Q1, Q2, Q3, A, B, applied, finalA, profile }) => {
    expect(calculateVisualResult(method, { Q1, Q2, Q3 })).toStrictEqual({
      ok: true,
      value: { base: { A, B }, applied, scores: { A: finalA, B }, profile },
    });
  });
  it('selects the fallback on a separate tie outside the 44 combinations', () => {
    expect(selectVisualProfile(method, { A: 2, B: 2 })).toMatchObject({
      id: 'both',
      title: 'Оба направления',
    });
  });
});

function publicationPaths(draft: VisualV1) {
  const result = validateVisualPublication(draft);
  if (result.ok) throw new Error('Expected publication to fail');
  return result.issues.map((issue) => issue.path);
}

describe('publication replays the answers independently of expected values', () => {
  it('allows saving a structurally valid draft but rejects a fabricated base and matching total', () => {
    const draft = example();
    Object.assign(draft.examples[0].expected, { base: { A: 4, B: 1 }, scores: { A: 6, B: 1 } });
    expect(validateVisualStructure(draft).ok).toBe(true);
    expect(inspectVisualDraft(draft)).toMatchObject({ canSave: true, publication: { ok: false } });
    expect(publicationPaths(draft)).toEqual([
      'examples[0].expected.base.A',
      'examples[0].expected.scores.A',
    ]);
  });
  it('checks the order of effects even when reversing them preserves the sums', () => {
    const draft = customMethod();
    draft.examples = [
      {
        id: 'reversed',
        answers: { slider: 2 },
        expected: {
          base: { A: 3, B: 0 },
          applied: ['positive', 'other'],
          scores: { A: 0, B: 4 },
          profile: 'design',
        },
      },
    ];
    expect(publicationPaths(draft)).toEqual([
      'examples[0].expected.applied[0]',
      'examples[0].expected.applied[1]',
      'examples[0].expected.profile',
    ]);
  });
  it('rejects multiple answer errors even when the expected code and field match the first', () => {
    const draft = example();
    draft.examples[3].answers.Q1 = 'missing';
    draft.examples[3].expected = { field: 'Q1', error: 'UNKNOWN_OPTION' };
    expect(publicationPaths(draft)).toContain('examples[3].expected.error');
  });
  it('rejects missed and spurious bonuses even with consistent arithmetic and profile', () => {
    const draft = example();
    draft.examples[0].answers.Q3 = 6;
    draft.examples[1].answers.Q3 = 7;
    expect(publicationPaths(draft)).toEqual(
      expect.arrayContaining([
        'examples[0].expected.applied[0]',
        'examples[1].expected.applied[0]',
      ]),
    );
  });
});

function customMethod() {
  const draft = example();
  draft.examples = [];
  draft.questions = [
    {
      id: 'choices',
      type: 'MULTI_CHOICE',
      required: false,
      maxChoices: 2,
      title: 'Выбор',
      options: [
        { id: 'red', label: 'Красный', weights: { A: -3 } },
        { id: 'blue', label: 'Синий', weights: { A: 1, B: 2 } },
        { id: 'green', label: 'Зелёный', weights: {} },
      ],
    },
    {
      id: 'slider',
      type: 'SLIDER',
      required: false,
      title: 'Балл',
      min: -4,
      max: 4,
      step: 2,
      bands: [
        { min: -4, max: -2, weights: { B: -1 } },
        { min: 2, max: 4, weights: { A: 3 } },
      ],
    },
    { ...draft.questions[0], required: false },
  ];
  draft.bonuses = [
    {
      id: 'first',
      chain: 'x',
      when: {
        all: [
          { answer: 'choices', op: 'selected', option: 'red' },
          {
            any: [
              { answer: 'Q1', op: 'selected', option: 'plan' },
              { answer: 'slider', op: 'lt', value: 0 },
            ],
          },
        ],
      },
      then: { scale: 'A', add: 5 },
    },
    {
      id: 'second',
      chain: 'x',
      when: { base: 'A', op: 'lte', value: 0 },
      then: { scale: 'A', add: 1 },
    },
    { id: 'other', chain: 'x', otherwise: true, then: { scale: 'A', add: -3 } },
    {
      id: 'positive',
      chain: 'y',
      when: { base: 'A', op: 'gt', value: 0 },
      then: { scale: 'B', add: 4 },
    },
    {
      id: 'negative',
      chain: 'y',
      when: { base: 'A', op: 'lt', value: 0 },
      then: { scale: 'B', add: -2 },
    },
    { id: 'zero', when: { answer: 'slider', op: 'eq', value: 0 }, then: { scale: 'B', add: 1 } },
    { id: 'last', when: { answer: 'slider', op: 'lte', value: 0 }, then: { scale: 'B', add: 1 } },
  ];
  const checked = validateVisualPublication(draft);
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.value;
}

describe('visual-v1 calculation', () => {
  it('uses the original base for both chains, applies only the first matching branch, and leaves inputs intact', () => {
    const method = customMethod();
    const answers = { choices: ['red', 'blue'], slider: -2 };
    const before = JSON.stringify({ method, answers });
    const result = calculateVisualResult(method, answers);
    expect(result).toStrictEqual({
      ok: true,
      value: {
        base: { A: -2, B: 1 },
        applied: ['first', 'negative', 'last'],
        scores: { A: 3, B: 0 },
        profile: 'design',
      },
    });
    expect(calculateVisualResult(method, answers)).toStrictEqual(result);
    expect(calculateVisualResult(method, { slider: -2, choices: ['blue', 'red'] })).toStrictEqual(
      result,
    );
    expect(JSON.stringify({ method, answers })).toBe(before);
  });
  it.each([
    [{}, { A: 0, B: 0 }, ['second'], { A: 1, B: 0 }, 'design'],
    [{ slider: 0 }, { A: 0, B: 0 }, ['second', 'zero', 'last'], { A: 1, B: 2 }, 'review'],
    [{ slider: -4 }, { A: 0, B: -1 }, ['second', 'last'], { A: 1, B: 0 }, 'design'],
    [{ slider: 2 }, { A: 3, B: 0 }, ['other', 'positive'], { A: 0, B: 4 }, 'review'],
    [{ slider: 4 }, { A: 3, B: 0 }, ['other', 'positive'], { A: 0, B: 4 }, 'review'],
    [{ choices: ['red'], Q1: 'plan' }, { A: 0, B: 0 }, ['first'], { A: 5, B: 0 }, 'design'],
    [
      { choices: ['red'], slider: 0 },
      { A: -3, B: 0 },
      ['second', 'negative', 'zero', 'last'],
      { A: -2, B: 0 },
      'review',
    ],
    [
      { choices: ['green'], Q1: 'plan' },
      { A: 3, B: 0 },
      ['other', 'positive'],
      { A: 0, B: 4 },
      'review',
    ],
  ])(
    'distinguishes skips, unweighted answers, zero and band endpoints for %j',
    (answers, base, applied, scores, profile) => {
      expect(calculateVisualResult(customMethod(), answers)).toStrictEqual({
        ok: true,
        value: { base, applied, scores, profile },
      });
    },
  );
  it('chooses by final totals, taking the first matching profile in version order', () => {
    const method = customMethod();
    method.profiles.unshift({
      id: 'preferred',
      title: 'Приоритет',
      recommendation: 'Повторите',
      when: { total: 'A', op: 'lt', otherTotal: 'B' },
    });
    expect(calculateVisualResult(method, { slider: 2 })).toMatchObject({
      ok: true,
      value: { profile: 'preferred' },
    });
  });
  it.each([
    [null, '$', 'INVALID_TYPE'],
    [[], '$', 'INVALID_TYPE'],
    ['answer', '$', 'INVALID_TYPE'],
    [{ choices: new Array<string>(1) }, 'choices', 'INVALID_TYPE'],
    [{ choices: [] }, 'choices', 'INVALID_TYPE'],
    [{ choices: 'red' }, 'choices', 'INVALID_TYPE'],
    [{ choices: ['red', 'red'] }, 'choices', 'DUPLICATE_OPTION'],
    [{ choices: ['red', 'green', 'blue'] }, 'choices', 'TOO_MANY_CHOICES'],
    [{ choices: ['plan'] }, 'choices', 'UNKNOWN_OPTION'],
    [{ slider: 1 }, 'slider', 'STEP_MISMATCH'],
    [{ slider: NaN }, 'slider', 'INVALID_TYPE'],
    [{ slider: '2' }, 'slider', 'INVALID_TYPE'],
    [{ slider: -6 }, 'slider', 'OUT_OF_RANGE'],
    [{ Q1: ['plan'] }, 'Q1', 'INVALID_TYPE'],
    [{ extra: 0 }, 'extra', 'UNKNOWN_QUESTION'],
  ])('returns no partial result for invalid answers %j', (answers, field, error) => {
    expect(calculateVisualResult(customMethod(), answers)).toStrictEqual({
      ok: false,
      errors: [{ field, error }],
    });
  });
  it('reports all input errors in question order', () => {
    expect(calculateVisualResult(example(), { Q3: 11, Q1: 'build' })).toStrictEqual({
      ok: false,
      errors: [
        { field: 'Q1', error: 'UNKNOWN_OPTION' },
        { field: 'Q2', error: 'REQUIRED' },
        { field: 'Q3', error: 'OUT_OF_RANGE' },
      ],
    });
  });
});
