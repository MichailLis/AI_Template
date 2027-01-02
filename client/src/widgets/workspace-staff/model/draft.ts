import type { DraftDto } from '@/shared/api/saas-library';

type Item = { id: string; key?: string };
type SavedQuestion = DraftDto['questions'][number];
export type Option = Item & { label: string };
export type Question = Item &
  Pick<SavedQuestion, 'title' | 'required' | 'type'> & { options: Option[] };
export type Draft = { revision: number; title: string; questions: Question[] };

export function edit(draft: DraftDto): Draft {
  return {
    revision: draft.revision,
    title: draft.title,
    questions: draft.questions.map((q) => ({
      ...q,
      id: q.key,
      options: q.options.map((o) => ({ ...o, id: o.key })),
    })),
  };
}

export function body({ revision, title, questions }: Draft) {
  return {
    revision,
    title,
    questions: questions.map(({ id: _id, options, ...q }) => ({
      ...q,
      options: options.map(({ id: _optionId, ...o }) => o),
    })),
  };
}

// A new item has a React identity only. The server allocates its permanent key.
export function newOption(label = ''): Option {
  return { id: crypto.randomUUID(), label };
}

export function newQuestion(type: Question['type']): Question {
  return {
    id: crypto.randomUUID(),
    type,
    required: true,
    title: '',
    options: isChoice(type) ? [newOption(), newOption()] : [],
  };
}

export function isChoice(type: Question['type']) {
  return type === 'SINGLE_CHOICE' || type === 'MULTI_CHOICE';
}

// Explicit local reapplication wins same-field conflicts. Keep independently added rows
// and remote reordering unless the author also changed the order here.
function mergeRows<T extends Item>(
  base: T[],
  local: T[],
  remote: T[],
  merge: (b: T, l: T, r: T) => T,
  restore: (row: T) => T,
) {
  const before = new Map(base.map((row) => [row.id, row]));
  const latest = new Map(remote.map((row) => [row.id, row]));
  const result: T[] = [];
  for (const row of local) {
    const b = before.get(row.id);
    const r = latest.get(row.id);
    if (!b) result.push(row);
    else if (r) result.push(merge(b, row, r));
    else if (JSON.stringify(b) !== JSON.stringify(row)) result.push(restore(row));
  }
  result.push(...remote.filter((row) => !before.has(row.id)));
  // Deletion and appending do not reorder the retained rows. Inserting in the
  // middle or moving rows explicitly gives precedence to the author's new order.
  const retained = new Set(local.map((row) => row.id));
  const unchanged = base.filter((row) => retained.has(row.id));
  if (unchanged.every((row, i) => row.id === local[i]?.id)) {
    const order = new Map(remote.map((row, i) => [row.id, i]));
    result.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
  return result;
}

export function reapply(base: DraftDto, local: Draft, latest: DraftDto): Draft {
  const fresh = edit(latest);
  return {
    ...fresh,
    title: local.title === base.title ? latest.title : local.title,
    questions: mergeRows(
      edit(base).questions,
      local.questions,
      fresh.questions,
      (b, l, r) => ({
        ...r,
        title: l.title === b.title ? r.title : l.title,
        required: l.required === b.required ? r.required : l.required,
        options: mergeRows(
          b.options,
          l.options,
          r.options,
          (prev, mine, theirs) => (mine.label === prev.label ? theirs : mine),
          (o) => newOption(o.label),
        ),
      }),
      ({ title, type, required, options }) => ({
        id: crypto.randomUUID(),
        title,
        type,
        required,
        options: options.map((o) => newOption(o.label)),
      }),
    ),
  };
}
