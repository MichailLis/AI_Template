import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  inspectVisualDraft,
  validateVisualPublication,
  validateVisualStructure,
  validateVisualExamples,
  validateVisualAnswers,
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
const issue = (path: string): unknown =>
  expect.objectContaining({ path, reason: expect.stringMatching(/\S/) as unknown });

function rejects(input: unknown, path: string) {
  const result = validateVisualPublication(input);
  expect(result.ok).toBe(false);
  expect(result.issues).toContainEqual(issue(path));
}

describe('visual-v1 publication', () => {
  it('accepts the unmodified versioned fixture, preserving order and keys', () => {
    const source = example();
    expect(validateVisualPublication(source)).toStrictEqual({
      ok: true,
      value: source,
      issues: [],
    });
    const draft = example();
    draft.questions.reverse();
    draft.questions[2].title = 'Новое название';
    draft.scales.A = 'План';
    expect(validateVisualPublication(draft)).toMatchObject({ ok: true, value: draft });
  });
  it('keeps unresolved drafts intact but blocks publication', () => {
    const draft = example();
    delete draft.scales.A;
    const review = inspectVisualDraft(draft);
    expect(review).toMatchObject({ canSave: true, draft, publication: { ok: false } });
    rejects(draft, 'questions[0].options[0].weights.A');
    rejects(draft, 'bonuses[0].when.all[0].base');
    rejects(draft, 'profiles[1].when.otherTotal');
  });
  it.each([
    ['formatVersion', 2],
    ['engineVersion', 'visual-v2'],
    ['eval', 'code'],
    ['title', ' '],
    ['scales', {}],
  ])('rejects invalid %s', (key, value) => rejects({ ...example(), [key]: value }, key));
  it('rejects duplicates and retired identifiers independently of labels', () => {
    const draft = example();
    draft.questions[1].id = 'Q1';
    const q = draft.questions[0];
    if (q.type !== 'SINGLE_CHOICE') throw new Error('Expected choice');
    q.options[1].id = 'plan';
    draft.bonuses.push(draft.bonuses[0]);
    draft.profiles[1].id = 'design';
    rejects(draft, 'questions[1].id');
    rejects(draft, 'questions[0].options[1].id');
    rejects(draft, 'bonuses[1].id');
    rejects(draft, 'profiles[1].id');
    const reused = validateVisualPublication(example(), {
      questions: ['Q2'],
      options: { Q1: ['check'] },
      scales: ['A'],
    });
    expect(reused.issues).toEqual(
      expect.arrayContaining([
        issue('questions[1].id'),
        issue('questions[0].options[1].id'),
        issue('scales.A'),
      ]),
    );
  });
  it('disallows implicit keys, non-integer weights and unknown weight references', () => {
    const draft = example();
    const q = draft.questions[0];
    if (q.type !== 'SINGLE_CHOICE') throw new Error('Expected choice');
    q.options[0].weights = { A: 0.5 };
    rejects(draft, 'questions[0].options[0].weights.A');
    q.options[0].weights = { unknown: 0 };
    rejects(draft, 'questions[0].options[0].weights.unknown');
    q.id = '1';
    rejects(draft, 'questions[0].id');
  });
  it('requires a final, unique fallback', () => {
    const draft = example();
    draft.profiles.pop();
    rejects(draft, 'profiles');
    draft.profiles.unshift(example().profiles[2]);
    draft.profiles.push(example().profiles[2]);
    rejects(draft, 'profiles[0].fallback');
  });
  it.each([
    [{ base: 'A', op: 'run', value: 1 }, 'op'],
    [{ base: 'A', op: 'gt', value: 2, script: 'x' }, 'script'],
    [{ total: 'A', op: 'gt', otherTotal: 'B' }, 'total'],
    [{ base: 'A', op: 'gte', value: 6 }, 'value'],
    [{ answer: 'Q1', op: 'gte', value: 2 }, 'answer'],
    [{ answer: 'Q3', op: 'gte', value: 11 }, 'value'],
    [{ answer: 'Q1', op: 'selected', option: 'build' }, 'option'],
    [{ answer: 'Q0', op: 'selected', option: 'plan' }, 'answer'],
    [{ any: [] }, 'any'],
  ])('whitelists typed operations, valid references and reachable thresholds %j', (when, key) => {
    const draft = example();
    Object.assign(draft.bonuses[0], { when });
    rejects(draft, 'bonuses[0].when.' + key);
  });
  it('supports ordered branching, optional questions, negative and sparse weights', () => {
    const draft = example();
    const q = draft.questions[0];
    if (q.type !== 'SINGLE_CHOICE') throw new Error('Expected choice');
    q.required = false;
    q.options[1].weights = { A: -5 };
    draft.bonuses = [
      { ...draft.bonuses[0], chain: 'c' },
      {
        id: 'R2',
        chain: 'c',
        when: {
          any: [
            { answer: 'Q1', op: 'selected', option: 'plan' },
            { base: 'A', op: 'lte', value: -5 },
          ],
        },
        then: { add: -1, scale: 'B' },
      },
      { id: 'R3', chain: 'c', otherwise: true, then: { add: 1, scale: 'A' } },
    ];
    draft.examples = [];
    expect(validateVisualPublication(draft).ok).toBe(true);
    draft.bonuses.reverse();
    rejects(draft, 'bonuses[0].otherwise');
  });
  it('checks multi-choice capacity, slider grid and inclusive, nonoverlapping bands', () => {
    const draft = example();
    Object.assign(draft.questions[0], { type: 'MULTI_CHOICE', maxChoices: 3 });
    rejects(draft, 'questions[0].maxChoices');
    Object.assign(draft.questions[0], { maxChoices: 2 });
    Object.assign(draft.questions[2], { step: 3 });
    rejects(draft, 'questions[2].max');
    const bands = [
      { min: 0, max: 5, weights: { B: -1 } },
      { min: 5, max: 10, weights: { A: 1 } },
    ];
    Object.assign(draft.questions[2], { step: 1, bands });
    rejects(draft, 'questions[2].bands[1].min');
    bands[1].min = 6;
    draft.examples = [];
    expect(validateVisualPublication(draft).ok).toBe(true);
  });
  it('limits charts to allowed scales and rejects private fields, unsupported links and inappropriate audiences', () => {
    const draft = example();
    const chart = { type: 'chart', audience: 'student', scales: ['A'] };
    Object.assign(draft.profiles[0], { blocks: [chart] });
    rejects(draft, 'profiles[0].blocks[0].scales[0]');
    draft.studentScales = ['A'];
    expect(validateVisualPublication(draft).ok).toBe(true);
    Object.assign(chart, { trace: true });
    rejects(draft, 'profiles[0].blocks[0].trace');
    Object.assign(draft.profiles[0], {
      blocks: [{ type: 'link', audience: 'student', text: 'link', url: 'javascript:alert(1)' }],
    });
    rejects(draft, 'profiles[0].blocks[0].url');
    Object.assign(draft.profiles[0], {
      blocks: [{ type: 'recommendation', audience: 'summary', text: 'x' }],
    });
    rejects(draft, 'profiles[0].blocks[0].audience');
  });
  it('limits document bytes, number of rules and nesting before recursion can overflow', () => {
    const draft = example();
    rejects({ ...draft, title: 'я'.repeat(530000) }, '$');
    rejects({ ...draft, bonuses: Array.from({ length: 257 }, () => draft.bonuses[0]) }, 'bonuses');
    let nested: unknown = { base: 'A', op: 'gt', value: 2 };
    for (let i = 0; i < 9; i++) nested = { all: [nested] };
    Object.assign(draft.bonuses[0], { when: nested });
    rejects(draft, 'bonuses[0].when' + '.all[0]'.repeat(8));
    for (let i = 0; i < 10000; i++) nested = { all: [nested] };
    Object.assign(draft.bonuses[0], { when: nested });
    expect(inspectVisualDraft(draft)).toMatchObject({ canSave: false });
  });
});

describe('visual-v1 edge cases', () => {
  it('identifies the offending nested operation with an editor-facing reason', () => {
    const draft = example();
    Object.assign(draft.bonuses[0], {
      when: { any: [{ all: [{ base: 'A', op: 'script', value: 1 }] }] },
    });
    const result = validateVisualPublication(draft);
    expect(result.issues[0]?.path).toBe('bonuses[0].when.any[0].all[0].op');
    expect(result.issues[0]?.reason).toMatch(/[а-я]/i);
  });
  it('bounds total nodes across otherwise small bonus groups', () => {
    const draft = example();
    draft.examples = [];
    draft.bonuses = Array.from({ length: 64 }, (_, i) => ({
      id: 'B' + i,
      then: { add: 1, scale: 'B' },
      when: {
        all: Array.from({ length: 32 }, () => ({ base: 'A', op: 'gte' as const, value: 1 })),
      },
    }));
    rejects(draft, 'bonuses[62].when.all[1]');
  });
  it('rejects malformed links without throwing', () => {
    const draft = example();
    Object.assign(draft.profiles[0], {
      blocks: [{ type: 'link', audience: 'staff', text: 'link', url: '?' }],
    });
    rejects(draft, 'profiles[0].blocks[0].url');
  });
  it('does not silently drop reserved JSON keys', () => {
    const draft = example();
    Object.assign(draft, { scales: JSON.parse('{"__proto__":"A","A":"A","B":"B"}') as unknown });
    rejects(draft, 'scales["__proto__"]');
  });
  it('validates options by question and declines unknown question keys on input', () => {
    const draft = example();
    expect(validateVisualAnswers(draft, { Q1: 'test', Q2: 'test', Q3: 6, Q4: 7 })).toEqual([
      { field: 'Q1', error: 'UNKNOWN_OPTION' },
      { field: 'Q4', error: 'UNKNOWN_QUESTION' },
    ]);
  });
  it('allows explicit tie priority before fallback and safe, ordered staff blocks', () => {
    const draft = example();
    draft.profiles.splice(2, 0, {
      id: 'tie',
      title: 'Ничья',
      recommendation: 'Повторить',
      when: { total: 'A', op: 'eq', otherTotal: 'B' },
      blocks: [
        { type: 'chart', audience: 'staff', scales: ['A', 'B'] },
        { type: 'link', text: 'Описание', url: 'https://example.org/help', audience: 'staff' },
        { type: 'text', text: 'Общее описание', audience: 'summary' },
      ],
    });
    draft.profileExample = { input: { A: 2, B: 2 }, expected: 'tie' };
    expect(validateVisualPublication(draft).ok).toBe(true);
  });
  it('rejects noncontiguous chains and unknown bonus targets', () => {
    const draft = example();
    const first = draft.bonuses[0];
    draft.bonuses = [
      { ...first, chain: 'x' },
      { ...first, id: 'R2' },
      { ...first, id: 'R3', chain: 'x', then: { add: 1, scale: 'absent' } },
    ];
    rejects(draft, 'bonuses[2].chain');
    rejects(draft, 'bonuses[2].then.scale');
  });
  it('respects multi-choice extrema and unreachable slider equality', () => {
    const draft = example();
    Object.assign(draft.questions[0], { type: 'MULTI_CHOICE', maxChoices: 2 });
    Object.assign(draft.questions[2], { step: 2 });
    draft.examples = [];
    Object.assign(draft.bonuses[0], { when: { answer: 'Q3', op: 'eq', value: 7 } });
    rejects(draft, 'bonuses[0].when.value');
    Object.assign(draft.bonuses[0], { when: { base: 'A', op: 'gte', value: 6 } });
    const q = draft.questions[0];
    if (q.type !== 'MULTI_CHOICE') throw new Error('Expected multi');
    q.options[1].weights = { A: 1 };
    expect(validateVisualPublication(draft).ok).toBe(true);
    q.maxChoices = 1;
    rejects(draft, 'bonuses[0].when.value');
  });
});

describe('visual-v1 controls', () => {
  it('checks R04 against actual input constraints, separately from the structure', () => {
    const draft = example();
    expect(validateVisualExamples(draft)).toEqual([]);
    const r04 = draft.examples[3];
    r04.answers.Q3 = 10;
    expect(validateVisualStructure(draft).ok).toBe(true);
    expect(validateVisualExamples(draft)).toContainEqual(issue('examples[3].expected.error'));
    rejects(draft, 'examples[3].expected.error');
    r04.answers.Q3 = 11;
    Object.assign(r04.expected, { field: 'Q1' });
    rejects(draft, 'examples[3].expected.field');
  });
  it('validates references, distinct controls, expected score arithmetic and tie card', () => {
    const draft = example();
    draft.examples[1].id = 'R01';
    draft.examples[0].answers.Q2 = 'unknown';
    Object.assign(draft.examples[2].expected, { applied: ['gone'] });
    draft.profileExample = { input: { A: 2, B: 2 }, expected: 'design' };
    rejects(draft, 'examples[1].id');
    rejects(draft, 'examples[0].answers.Q2');
    rejects(draft, 'examples[2].expected.applied[0]');
    rejects(draft, 'profileExample.expected');
    const broken = example();
    Object.assign(broken.examples[0].expected, { scores: { A: 5, B: 1 } });
    rejects(broken, 'examples[0].expected.scores.A');
  });
  it('checks missing answers, type, duplicate choices, range and step without scoring', () => {
    const draft = example();
    Object.assign(draft.questions[0], { type: 'MULTI_CHOICE', maxChoices: 1 });
    Object.assign(draft.questions[2], { step: 2, required: false });
    const check = (answers: Record<string, unknown>) => validateVisualAnswers(draft, answers);
    expect(check({ Q1: ['plan'], Q2: 'test' })).toEqual([]);
    expect(check({ Q1: ['plan'], Q2: 'test', Q3: 0 })).toEqual([]);
    expect(check({ Q1: ['plan'], Q2: 'test', Q3: 10 })).toEqual([]);
    expect(check({ Q1: ['plan', 'plan'], Q3: 3 })).toEqual([
      { field: 'Q1', error: 'DUPLICATE_OPTION' },
      { field: 'Q2', error: 'REQUIRED' },
      { field: 'Q3', error: 'STEP_MISMATCH' },
    ]);
    expect(check({ Q1: ['plan', 'check'], Q2: 3, Q3: 11 })).toEqual([
      { field: 'Q1', error: 'TOO_MANY_CHOICES' },
      { field: 'Q2', error: 'INVALID_TYPE' },
      { field: 'Q3', error: 'OUT_OF_RANGE' },
    ]);
  });
});
