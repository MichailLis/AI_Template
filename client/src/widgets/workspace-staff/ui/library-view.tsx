import { ArrowUpRight, BookOpen, ChevronLeft, Link2, Plus } from 'lucide-react';
import { useState } from 'react';

import {
  adminBadgeClassNames as badges,
  adminClassNames as styles,
} from '@/shared/ui/admin-design-tokens';
import { AdminSelectField } from '@/shared/ui/admin-select-field';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

import { status, useLibrary } from '../model/library';
import { useCreateTest, usePublication, usePublicLinks } from '../model/library-actions';

import { DraftEditor } from './draft-editor';

import type { Scope } from '../model/library';
import type { LibraryTopicDto, LinkDto, TemplateDto } from '@/shared/api/saas-library';

type PanelProps = { scope: Scope; topic: LibraryTopicDto; refresh: () => void };
function CreateTest({
  scope,
  templates,
  open,
}: {
  scope: Scope;
  templates: TemplateDto[];
  open: (id: number) => void;
}) {
  const [template, setTemplate] = useState(0);
  const create = useCreateTest(scope, template);
  const [created, setCreated] = useState('');
  return (
    <form
      className="grid gap-4 rounded-xl border border-admin-border bg-admin-panel p-5 shadow-xs"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const title = String(data.get('title') ?? '').trim();
        const slug = String(data.get('slug'));
        const form = event.currentTarget;
        create.submit({ title, slug }, (test) => {
          form.reset();
          setTemplate(0);
          setCreated(test.title);
          open(test.id);
        });
      }}
    >
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <BookOpen className="size-5 text-admin-accent" />
        Новый тест
      </h2>
      <fieldset disabled={create.pending} className="grid min-w-0 items-end gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium" htmlFor="source-template">
          Шаблон
          <AdminSelectField
            id="source-template"
            value={template}
            onChange={(event) => setTemplate(Number(event.target.value))}
          >
            <option value="0">С нуля</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} · версия {t.versionNumber}
              </option>
            ))}
          </AdminSelectField>
        </label>
        <label className="grid gap-1.5 text-sm font-medium" htmlFor="topic-slug">
          Код теста
          <Input
            id="topic-slug"
            name="slug"
            required
            maxLength={100}
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            title="Строчные латинские буквы и цифры, разделённые дефисами"
            placeholder="project-2026"
          />
        </label>
        {!template && (
          <label className="grid gap-1.5 text-sm font-medium" htmlFor="topic-title">
            Название теста
            <Input id="topic-title" name="title" maxLength={500} required />
          </label>
        )}
        {!!template && (
          <p className="text-sm text-admin-muted">
            В кабинете появится независимая копия. Изменения шаблона на неё не повлияют.
          </p>
        )}
        <Button className="justify-self-start" type="submit">
          <Plus />
          {template ? 'Взять из библиотеки' : 'Создать тест'}
        </Button>
      </fieldset>
      {create.error && (
        <p role="alert" className={styles.panel.warningInline}>
          {status(create.error) === 409
            ? 'Проверьте, свободен ли код теста и доступен ли шаблон.'
            : 'Не удалось создать тест. Проверьте поля и повторите попытку.'}
        </p>
      )}
      {created && (
        <p role="status" className="text-sm wrap-anywhere">
          Создан тест «{created}».
        </p>
      )}
    </form>
  );
}

function Publication({ scope, topic, refresh }: PanelProps) {
  const { publish, reload, pending, error } = usePublication(scope, topic, refresh);
  const revision = topic.draftRevision;
  if (!revision) return null;
  return (
    <section className="grid justify-items-start gap-2">
      <p>Ревизия {revision}</p>
      <Button disabled={pending} onClick={publish}>
        Опубликовать
      </Button>
      {error && (
        <div role="alert" className={styles.panel.warningInline}>
          {status(error) === 409
            ? 'Ревизия изменилась. Обновите данные перед публикацией.'
            : 'Публикация не удалась. Проверьте черновик и соединение.'}
          <Button variant="link" onClick={reload}>
            Обновить
          </Button>
        </div>
      )}
    </section>
  );
}

function PublicLinks({ scope, topic, links, refresh }: PanelProps & { links: LinkDto[] }) {
  const { issue, move, pending, reload, error } = usePublicLinks(scope, topic, refresh);
  const versionId = topic.publishedVersionId;
  if (!versionId) return null;
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border border-admin-border bg-admin-panel p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Link2 className="size-5 text-admin-accent" />
          Публичные ссылки
        </h2>
        <Button variant="outline" disabled={pending} onClick={issue}>
          Выпустить ссылку
        </Button>
      </div>
      <p className="text-sm text-admin-muted">
        Новые ссылки откроют версию {topic.publishedVersionNumber}. Начатые попытки сохранят
        исходную версию.
      </p>
      {links.map((link) => (
        <div
          key={link.id}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-admin-border pt-3"
        >
          {link.isActive ? (
            <a
              href={'/t/' + encodeURIComponent(link.shortCode) + '/start'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 items-center gap-1 text-admin-accent underline underline-offset-4"
              title="Открыть тест в новой вкладке"
            >
              <code className="text-sm wrap-anywhere">{link.shortCode}</code>
              <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <code className="text-sm wrap-anywhere">{link.shortCode}</code>
          )}
          {!link.isActive && <span className={badges.pillWarning}>Отключена</span>}
          {link.currentVersionId === versionId ? (
            <span className={badges.pillSuccess}>Версия {topic.publishedVersionNumber}</span>
          ) : (
            <Button variant="outline" disabled={pending} onClick={() => move(link.id)}>
              Перевести на версию {topic.publishedVersionNumber}
            </Button>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className={styles.panel.warningInline}>
          Не удалось изменить ссылку. Проверьте версию и соединение.
          <Button variant="link" onClick={reload}>
            Обновить
          </Button>
        </p>
      )}
    </section>
  );
}

function Topics({ topics, open }: { topics: LibraryTopicDto[]; open: (id: number) => void }) {
  if (!topics.length) return <p className={styles.panel.empty}>Пока нет доступных тестов.</p>;
  return (
    <ul className="divide-y divide-admin-border rounded-xl border border-admin-border bg-admin-panel shadow-xs">
      {topics.map((topic) => (
        <li key={topic.id} className="flex flex-wrap items-center gap-3 p-4 sm:px-6">
          <div className="grid min-w-0 flex-1 basis-52 gap-1 wrap-anywhere">
            <h2 className="font-semibold">{topic.title}</h2>
            <p className="text-sm text-admin-muted">
              {topic.slug} ·{' '}
              {topic.publishedVersionNumber
                ? 'Опубликована версия ' + topic.publishedVersionNumber
                : 'Не опубликован'}
            </p>
          </div>
          <Button
            variant="outline"
            aria-label={'Открыть ' + topic.title}
            onClick={() => open(topic.id)}
          >
            Открыть
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function LibraryView({ scope }: { scope: Scope }) {
  const [id, open] = useState<number>();
  const { can, topics, links, templates, loading, error, unavailable, refresh } = useLibrary(scope);
  const topic = topics.find((t) => t.id === id);
  if (loading && !topic) return <p role="status">Загружаем библиотеку…</p>;
  if (unavailable || (!topic && error))
    return (
      <div role="alert" className={styles.panel.warningInline}>
        Не удалось открыть библиотеку.
        <Button variant="link" onClick={refresh}>
          Повторить
        </Button>
      </div>
    );
  if (!topic)
    return (
      <>
        <h1 className="text-3xl font-semibold tracking-tight">Библиотека тестов</h1>
        {can.create && (
          <CreateTest
            scope={scope}
            templates={templates}
            open={(created) => {
              if (can.read) open(created);
              refresh();
            }}
          />
        )}
        {can.read && <Topics topics={topics} open={open} />}
      </>
    );
  return (
    <div key={topic.id} className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="link" className="px-0" onClick={() => open(undefined)}>
          <ChevronLeft />К списку тестов
        </Button>
        {topic.publishedVersionNumber && (
          <span className={badges.pillSuccess}>
            Опубликована версия {topic.publishedVersionNumber}
          </span>
        )}
      </div>
      <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{topic.title}</h1>
      {error && (
        <p role="alert" className={styles.panel.warningInline}>
          Не удалось обновить список.
          <Button variant="link" onClick={refresh}>
            Повторить
          </Button>
        </p>
      )}
      {can.edit && topic.draftRevision && (
        <DraftEditor scope={scope} topicId={topic.id} onChanged={refresh} />
      )}
      {can.publish && !can.edit && <Publication topic={topic} scope={scope} refresh={refresh} />}
      {can.links && (
        <PublicLinks
          topic={topic}
          links={links.filter((l) => l.topicId === id)}
          scope={scope}
          refresh={refresh}
        />
      )}
    </div>
  );
}
