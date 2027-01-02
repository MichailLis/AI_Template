import { expect, it } from 'vitest';

import { body, edit, reapply } from './draft';

import type { DraftDto } from '@/shared/api/saas-library';

const original: DraftDto = {
  topicId: 5,
  versionId: 11,
  versionNumber: 1,
  revision: 3,
  title: 'Пробный',
  visual: false,
  issues: [],
  sourceTemplateVersionId: 1,
  publishedVersionId: null,
  questions: [
    {
      key: 'q',
      title: 'Кто?',
      type: 'SINGLE_CHOICE',
      required: true,
      options: [
        { key: 'a', label: 'Анна' },
        { key: 'b', label: 'Борис' },
      ],
    },
    { key: 'x', title: 'Как?', type: 'OPEN_TEXT', required: false, options: [] },
  ],
};

it('preserves keys when reordering and omits local IDs for newly added labels', () => {
  const local = edit(original);
  const [q, x] = local.questions;
  local.questions = [
    x,
    { ...q, title: 'Где?', options: [q.options[1], { id: 'temporary', label: 'Анна' }] },
  ];
  expect(body(local)).toEqual({
    revision: 3,
    title: 'Пробный',
    questions: [
      original.questions[1],
      {
        ...original.questions[0],
        title: 'Где?',
        options: [{ key: 'b', label: 'Борис' }, { label: 'Анна' }],
      },
    ],
  });
});

it('applies local edits and ordering to a fresh revision while retaining independent edits', () => {
  const local = edit(original);
  local.questions[0].options[0].label = 'Ася';
  local.questions.reverse();
  const remote = structuredClone(original);
  remote.revision++;
  remote.title = 'Новая версия';
  remote.questions[0].required = false;
  remote.questions[0].options[1].label = 'Боря';
  remote.questions.push({ ...remote.questions[1], key: 'y' });
  const merged = body(reapply(original, local, remote));
  expect(merged).toMatchObject({
    revision: 4,
    title: remote.title,
    questions: [
      { key: 'x' },
      {
        key: 'q',
        required: false,
        options: [
          { key: 'a', label: 'Ася' },
          { key: 'b', label: 'Боря' },
        ],
      },
      { key: 'y' },
    ],
  });
  expect(original.questions[0].options[0].label).toBe('Анна');
});

it('does not resurrect retired keys when restoring local edits to a deleted item', () => {
  const local = edit(original);
  local.questions[0].title = 'Кто вы?';
  const remote = { ...original, revision: 4, questions: [] };
  const merged = body(reapply(original, local, remote));
  expect(merged.questions).toEqual([
    {
      title: 'Кто вы?',
      type: 'SINGLE_CHOICE',
      required: true,
      options: [{ label: 'Анна' }, { label: 'Борис' }],
    },
  ]);
});

it('preserves a concurrent reorder when only deleting one row and appending another', () => {
  const base = structuredClone(original);
  base.questions.unshift({ ...base.questions[1], key: 'old' });
  const local = edit(base);
  local.questions.shift();
  local.questions.push({
    id: 'mine',
    type: 'OPEN_TEXT',
    title: 'Новый',
    required: false,
    options: [],
  });
  const latest = { ...base, revision: 4, questions: [...base.questions].reverse() };
  const merged = body(reapply(base, local, latest));
  expect(merged.questions.map((q) => q.key ?? q.title)).toEqual(['x', 'q', 'Новый']);
});
