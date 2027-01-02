import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { adminClassNames as styles } from '@/shared/ui/admin-design-tokens';
import { AdminSelectField } from '@/shared/ui/admin-select-field';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';

import { isChoice, newOption, newQuestion } from '../model/draft';

import type { Question } from '../model/draft';

const labels: Record<Question['type'], string> = {
  SINGLE_CHOICE: 'Один ответ',
  MULTI_CHOICE: 'Несколько ответов',
  SLIDER: 'Шкала',
  OPEN_TEXT: 'Свободный ответ',
};
function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => (index === i ? value : item));
}
function RowActions<T>({
  items,
  change,
  index,
  label,
}: {
  items: T[];
  change: (rows: T[]) => void;
  index: number;
  label: string;
}) {
  function move(to: number) {
    const rows = items.slice();
    rows.splice(index, 1);
    rows.splice(to, 0, items[index]);
    change(rows);
  }
  return (
    <div className="flex items-center">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={label + ' вверх'}
        disabled={index === 0}
        onClick={() => move(index - 1)}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={label + ' вниз'}
        disabled={index === items.length - 1}
        onClick={() => move(index + 1)}
      >
        <ArrowDown />
      </Button>
      <Button
        type="button"
        variant="ghost"
        className={styles.iconButton.danger}
        size="icon"
        aria-label={'Удалить — ' + label}
        onClick={() => change(items.filter((_, i) => i !== index))}
      >
        <Trash2 />
      </Button>
    </div>
  );
}

function Options({
  question,
  index,
  onChange,
}: {
  question: Question;
  index: number;
  onChange: (question: Question) => void;
}) {
  const options = question.options;
  const change = (rows: Question['options']) => onChange({ ...question, options: rows });
  return (
    <div className="grid gap-2">
      {options.map((option, i) => {
        const label = 'Вариант ' + (i + 1) + ' вопроса ' + (index + 1);
        return (
          <div key={option.id} className="flex flex-wrap items-center gap-2">
            <span className="w-5 text-center text-sm text-admin-muted">{i + 1}</span>
            <Textarea
              required
              maxLength={4096}
              rows={1}
              className="min-h-10 min-w-32 flex-1"
              aria-label={label}
              value={option.label}
              onChange={(event) =>
                change(replace(options, i, { ...option, label: event.target.value }))
              }
            />
            <RowActions items={options} index={i} label={label} change={change} />
          </div>
        );
      })}
      <Button
        type="button"
        className="justify-self-start"
        variant="outline"
        size="sm"
        disabled={options.length >= 64}
        onClick={() => change([...options, newOption()])}
      >
        <Plus />
        Добавить вариант
      </Button>
    </div>
  );
}

type Props = { questions: Question[]; visual: boolean; change: (items: Question[]) => void };

export function DraftQuestions({ questions, visual, change }: Props) {
  const [type, setType] = useState<Question['type']>('SINGLE_CHOICE');
  return (
    <div className="grid gap-4">
      {questions.map((question, index) => {
        const label = 'Вопрос ' + (index + 1);
        const update = (q: Question) => change(replace(questions, index, q));
        return (
          <section
            key={question.id}
            className="grid min-w-0 gap-3 rounded-xl bg-admin-panel-muted/70 p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium">
                {label} · {labels[question.type]}
              </h3>
              <RowActions items={questions} index={index} label={label} change={change} />
            </div>
            <Textarea
              className="min-h-16"
              rows={2}
              maxLength={4096}
              required
              aria-label={label}
              value={question.title}
              onChange={(event) => update({ ...question, title: event.target.value })}
            />
            {isChoice(question.type) && (
              <Options question={question} index={index} onChange={update} />
            )}
            <label className={styles.form.checkboxLabel} htmlFor={'required-' + question.id}>
              <input
                id={'required-' + question.id}
                type="checkbox"
                checked={question.required}
                onChange={(event) => update({ ...question, required: event.target.checked })}
              />
              Обязательный вопрос
            </label>
          </section>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <AdminSelectField
          aria-label="Тип нового вопроса"
          value={type}
          className="max-w-56"
          onChange={(event) => setType(event.target.value as Question['type'])}
        >
          {Object.entries(labels)
            .filter(([id]) => !visual || id !== 'OPEN_TEXT')
            .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </AdminSelectField>
        <Button
          type="button"
          variant="outline"
          disabled={questions.length >= 256}
          onClick={() => change([...questions, newQuestion(type)])}
        >
          <Plus />
          Добавить вопрос
        </Button>
      </div>
    </div>
  );
}
