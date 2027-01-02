import { GraduationCap } from 'lucide-react';

import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';

import { useRegistration } from '../model/registration';

import type { StudentStartedDto } from '@/shared/api/saas-student';

function IdentityFields() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="studentName">Имя</Label>
        <Input id="studentName" name="studentName" required maxLength={200} pattern=".*\S.*" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="studentLastInitial">Первая буква фамилии</Label>
        <Input
          id="studentLastInitial"
          name="studentLastInitial"
          required
          maxLength={1}
          pattern="\p{L}"
          placeholder="И"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="groupOrClass">Группа или класс</Label>
        <Input
          id="groupOrClass"
          name="groupOrClass"
          required
          maxLength={120}
          pattern=".*\S.*"
          placeholder="ИС-21"
        />
      </div>
    </div>
  );
}

export function Registration({
  code,
  onStart,
}: {
  code: string;
  onStart: (attempt: StudentStartedDto) => void;
}) {
  const form = useRegistration(code, onStart);
  const { consent } = form;
  if (form.failed)
    return (
      <div className="grid gap-4">
        <p role="alert">Тест недоступен. Проверьте ссылку и подключение к интернету.</p>
        <Button onClick={form.refresh} disabled={form.pending}>
          Повторить
        </Button>
      </div>
    );
  if (!consent) return <p role="status">Загружаем тест…</p>;
  return (
    <form className="grid gap-6" onSubmit={form.submit} autoComplete="off">
      <div className="flex items-center gap-4">
        <GraduationCap className="size-10 shrink-0 text-primary" aria-hidden="true" />
        <div>
          <p className="text-sm text-muted-foreground">Версия {consent.versionNumber}</p>
          <h1 className="text-2xl font-bold">{consent.title}</h1>
        </div>
      </div>
      <IdentityFields />
      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-muted/60 p-4 text-sm leading-relaxed">
        <input
          key={consent.consentVersion}
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-primary"
          name="consentAccepted"
          required
        />
        <span className="whitespace-pre-line">{consent.consentText}</span>
      </label>
      {form.rejected && (
        <p role="alert" className="text-sm text-destructive">
          {form.changed
            ? 'Условия изменились. Прочитайте их и подтвердите согласие заново.'
            : 'Не удалось начать тест. Проверьте данные и уточните у преподавателя, остались ли попытки.'}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        До завершения теста не закрывайте и не обновляйте эту вкладку.
      </p>
      <Button type="submit" className="h-12" disabled={form.pending}>
        Начать тест
      </Button>
    </form>
  );
}
