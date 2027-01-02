import { CircleCheck } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';

import { useAttempt } from '../model/use-attempt';

import { QuestionField } from './question';
import { Registration } from './registration';

import type { AttemptProps } from '../model/use-attempt';
import type { StudentStartedDto, StudentProgressDto } from '@/shared/api/saas-student';

function Run(props: AttemptProps) {
  const { questions, title, versionNumber } = props.session;
  const attempt = useAttempt(props);
  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>Версия {versionNumber}</span>
          <span>
            Отвечено {attempt.count} из {questions.length}
          </span>
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <progress
          aria-label="Прогресс"
          className="h-2 w-full accent-primary"
          value={attempt.count}
          max={questions.length}
        />
      </header>
      {questions.map((question, index) => (
        <fieldset className="min-w-0" key={question.key} disabled={attempt.disabled}>
          <legend className="mb-3 text-lg font-semibold">
            {index + 1}. {question.title}
            {!question.required && (
              <span className="text-sm font-normal text-muted-foreground"> (необязательно)</span>
            )}
          </legend>
          <QuestionField
            question={question}
            answer={attempt.draft.get(question.key)}
            change={attempt.change}
          />
          {!question.required && attempt.complete.has(question.key) && (
            <Button
              className="mt-2"
              size="sm"
              variant="ghost"
              onClick={() => attempt.change({ questionKey: question.key })}
            >
              Убрать ответ
            </Button>
          )}
        </fieldset>
      ))}
      <footer className="grid gap-3 border-t pt-4">
        {attempt.failed ? (
          <div className="grid gap-2">
            <p className="text-sm text-destructive" role="alert">
              Не удалось подтвердить отправку. Ваши ответы остались в этой вкладке.
            </p>
            <Button variant="outline" disabled={attempt.checking} onClick={() => attempt.recover()}>
              Проверить и сохранить ответы
            </Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {attempt.saving && 'Сохраняем ответы…'}
            {!attempt.saving && attempt.count > 0 && !attempt.cleared && 'Ответы сохранены'}
          </p>
        )}
        {attempt.cleared && (
          <p role="alert">Вы очистили обязательный ответ. Заполните его заново.</p>
        )}
        {attempt.missing && (
          <p className="text-sm">Для завершения ответьте на все обязательные вопросы.</p>
        )}
        <Button className="h-12" disabled={!attempt.canFinish} onClick={() => attempt.finish()}>
          Завершить тест
        </Button>
      </footer>
    </div>
  );
}

function StudentFlow({ code }: { code: string }) {
  const [attempt, setAttempt] = useState<StudentStartedDto | StudentProgressDto>();
  if (!attempt) return <Registration code={code} onStart={setAttempt} />;
  if ('token' in attempt) return <Run code={code} session={attempt} onComplete={setAttempt} />;
  return (
    <div className="grid justify-items-center gap-3 text-center" role="status">
      <CircleCheck className="size-12 text-primary" aria-hidden="true" />
      <h1 className="text-2xl font-bold">Ответы отправлены</h1>
      <p>{attempt.title}</p>
      <p className="text-sm text-muted-foreground">Версия {attempt.versionNumber}</p>
      <p>Спасибо за участие! Вкладку можно закрыть.</p>
    </div>
  );
}

export function SaasAttempt({ code }: { code: string }) {
  return (
    <main className="min-h-screen bg-linear-to-br/srgb from-primary/5 via-background to-accent/10 px-4 py-8 md:py-16">
      <Card className="mx-auto max-w-2xl overflow-hidden shadow-lg">
        <div className="h-1 bg-linear-to-r/srgb from-primary via-accent to-secondary" />
        <CardContent className="p-5 wrap-anywhere sm:p-8">
          <StudentFlow key={code} code={encodeURIComponent(code)} />
        </CardContent>
      </Card>
    </main>
  );
}
