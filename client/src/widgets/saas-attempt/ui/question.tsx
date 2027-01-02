import { Textarea } from '@/shared/ui/textarea';

import type { Answer, Question } from '../model/use-attempt';

type FieldProps = {
  question: Question;
  answer?: Answer;
  change: (answer: Answer) => void;
};

function Choice({ question, answer, change }: FieldProps) {
  const { key, type, options, maxChoices } = question;
  const multiple = type === 'MULTI_CHOICE';
  const choices = answer?.choices ?? [];

  function choose(value: string) {
    if (!multiple) return change({ questionKey: key, choices: [value] });
    const next = choices.includes(value)
      ? choices.filter((item) => item !== value)
      : [...choices, value];
    change({ questionKey: key, choices: next });
  }

  return (
    <div className="grid gap-2">
      {multiple && (
        <p className="text-sm text-muted-foreground">Выберите до {maxChoices} вариантов.</p>
      )}
      {options.map((option) => (
        <label
          key={option.key}
          className="flex items-center gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5"
        >
          <input
            type={multiple ? 'checkbox' : 'radio'}
            className="size-4 shrink-0 accent-primary"
            name={key}
            value={option.key}
            checked={choices.includes(option.key)}
            disabled={multiple && !choices.includes(option.key) && choices.length === maxChoices}
            onChange={() => choose(option.key)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

export function QuestionField(props: FieldProps) {
  const { question, answer, change } = props;
  const { key, title, type, min, max, step } = question;
  if (type === 'OPEN_TEXT')
    return (
      <Textarea
        aria-label={title}
        name={key}
        rows={4}
        maxLength={10000}
        value={answer?.text ?? ''}
        onChange={(event) => change({ questionKey: key, text: event.currentTarget.value })}
      />
    );
  if (type === 'SLIDER')
    return (
      <div className="grid gap-2">
        <input
          aria-label={title}
          name={key}
          type="range"
          min={min}
          max={max}
          step={step}
          value={answer?.number ?? min}
          className="h-8 w-full accent-primary"
          onChange={(event) =>
            change({ questionKey: key, number: event.currentTarget.valueAsNumber })
          }
          onClick={(event) =>
            change({ questionKey: key, number: event.currentTarget.valueAsNumber })
          }
          onKeyUp={(event) => {
            if (event.key === 'Home') change({ questionKey: key, number: min });
          }}
        />
        <div className="flex justify-between text-sm text-muted-foreground">
          <span>{min}</span>
          <span className="font-semibold text-foreground">
            {answer?.number ?? 'Выберите значение'}
          </span>
          <span>{max}</span>
        </div>
      </div>
    );
  return <Choice {...props} />;
}
