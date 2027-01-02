import { Save, Send } from 'lucide-react';

import { libraryGetDraft } from '@/shared/api/saas-library';
import {
  adminBadgeClassNames as badges,
  adminClassNames as styles,
} from '@/shared/ui/admin-design-tokens';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

import { denied, rights, status, useLibraryQuery } from '../model/library';
import { useRevision } from '../model/revision';

import { DraftQuestions } from './draft-questions';

import type { Scope } from '../model/library';
import type { DraftDto } from '@/shared/api/saas-library';

type EditorProps = { scope: Scope; initial: DraftDto; onChanged: () => void };
function Comparison({ remote, resolve }: { remote: DraftDto; resolve: (mine: boolean) => void }) {
  return (
    <section className="grid gap-3">
      <div className="max-h-64 overflow-auto rounded-lg bg-admin-panel p-3 text-admin-foreground">
        <p className="text-xs text-admin-muted">На сервере · ревизия {remote.revision}</p>
        <strong className="wrap-anywhere">{remote.title}</strong>
        <ol className="ml-5 list-decimal wrap-anywhere">
          {remote.questions.map((q) => (
            <li key={q.key}>
              {q.title} · {q.required ? 'обязательный' : 'необязательный'}
              <ul className="ml-4 list-disc">
                {q.options.map((o) => (
                  <li key={o.key}>{o.label}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
      <p>
        Если вы меняли одно и то же поле, при повторном применении останется ваш вариант. Проверьте
        результат перед сохранением.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => resolve(true)}>
          Применить мои правки
        </Button>
        <Button type="button" variant="outline" onClick={() => resolve(false)}>
          Взять версию сервера
        </Button>
      </div>
    </section>
  );
}
function DraftNotice({ model }: { model: ReturnType<typeof useRevision> }) {
  const { base, dirty, state, pending, error, submit, remote, resolve } = model;
  if (state === 'publishedOffline')
    return (
      <p role="status" className={styles.panel.infoInline}>
        Версия опубликована.{' '}
        {pending ? (
          'Загружаем новый черновик…'
        ) : (
          <Button type="button" variant="link" onClick={() => submit('reload')}>
            Загрузить новый черновик
          </Button>
        )}
      </p>
    );
  if (state === 'conflict')
    return (
      <div role="alert" className={styles.panel.warningInline}>
        <p className="mb-2 font-semibold">Черновик изменился. Ваши правки остались в форме.</p>
        {remote && <Comparison remote={remote} resolve={resolve} />}
        {!remote && (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => submit('compare')}
          >
            Загрузить для сравнения
          </Button>
        )}
      </div>
    );
  if (error)
    return (
      <p role="alert" className={styles.panel.dangerInline}>
        {status(error) === 400
          ? 'Проверьте название, вопросы и варианты ответов.'
          : 'Не удалось выполнить действие. Проверьте соединение и повторите попытку.'}
      </p>
    );
  if (dirty)
    return (
      <p role="status" className="text-sm text-admin-muted">
        Есть несохранённые изменения
      </p>
    );
  if (base.issues.length)
    return (
      <div role="alert" className={styles.panel.warningInline}>
        <p className="font-semibold">Перед публикацией исправьте замечания</p>
        {base.issues.map((issue) => (
          <p className="wrap-anywhere" key={issue.path + issue.reason}>
            {issue.path} · {issue.reason}
          </p>
        ))}
      </div>
    );
  if (state === 'published')
    return (
      <p role="status" className={styles.panel.infoInline}>
        Версия опубликована. Существующие ссылки не изменились.
      </p>
    );
  if (state === 'saved')
    return (
      <p role="status" className="text-sm text-admin-muted">
        Черновик сохранён
      </p>
    );
  return null;
}

function Editor({ scope, initial, onChanged }: EditorProps) {
  const model = useRevision(scope, initial, onChanged);
  const { base, draft, setDraft, dirty, submit, pending, state } = model;
  const blocked = pending || state === 'publishedOffline';
  return (
    <form
      className="grid min-w-0 gap-4 rounded-xl border border-admin-border bg-admin-panel p-4 shadow-xs sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !blocked && state !== 'conflict') submit('save');
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">Черновик · версия {base.versionNumber}</h2>
        <span className={badges.pillNeutral}>Ревизия {base.revision}</span>
        {base.sourceTemplateVersionId && (
          <span className="text-xs text-admin-muted">
            ID исходной версии шаблона {base.sourceTemplateVersionId}
          </span>
        )}
      </div>
      <fieldset disabled={blocked} className="grid min-w-0 gap-4">
        <label className="grid gap-1.5 text-sm font-medium" htmlFor="draft-title">
          Название теста
          <Input
            id="draft-title"
            required
            maxLength={500}
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </label>
        <DraftQuestions
          questions={draft.questions}
          visual={base.visual}
          change={(questions) => setDraft({ ...draft, questions })}
        />
      </fieldset>
      <DraftNotice model={model} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!dirty || blocked || state === 'conflict'}>
          <Save />
          Сохранить черновик
        </Button>
        {rights(scope.self).publish && (
          <Button
            variant="outline"
            type="button"
            disabled={dirty || blocked || state === 'conflict' || !!base.issues.length}
            onClick={() => submit('publish')}
          >
            <Send />
            Опубликовать
          </Button>
        )}
      </div>
    </form>
  );
}

export function DraftEditor({
  scope,
  topicId,
  onChanged,
}: Omit<EditorProps, 'initial'> & { topicId: number }) {
  const query = useLibraryQuery(scope, 'draft-' + topicId, (slug, signal) =>
    libraryGetDraft(slug, topicId, { signal }),
  );
  const warning = query.isError && (
    <div role="alert" className={styles.panel.warningInline}>
      Не удалось загрузить черновик.
      <Button variant="link" onClick={() => void query.refetch()}>
        Повторить
      </Button>
    </div>
  );
  if (denied(query.error)) return warning;
  if (!query.data || !query.isFetchedAfterMount)
    return warning || <p role="status">Загружаем черновик…</p>;
  return (
    <>
      {warning}
      <Editor scope={scope} initial={query.data} onChanged={onChanged} />
    </>
  );
}
