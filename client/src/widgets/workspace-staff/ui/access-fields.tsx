import { Check, Link2, NotebookText } from 'lucide-react';

import { adminClassNames as styles } from '@/shared/ui/admin-design-tokens';
import { Button } from '@/shared/ui/button';

import { effectiveActions, permissions, presets } from '../model/access';

import type { Access, Permission, Team } from '../model/types';

type Props = { team: Team; access: Access };

export function AccessSummary({ team, access }: Props) {
  const actions = effectiveActions(access, team);
  return (
    <section
      className="grid gap-3 rounded-xl bg-admin-accent-soft/60 p-4 text-sm"
      aria-live="polite"
    >
      <h3 className="font-semibold">Доступные действия</h3>
      {actions.length ? (
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {actions.map((action) => (
            <li key={String(action)} className="flex items-center gap-1.5">
              <Check className="size-4 shrink-0 text-admin-accent" />
              {action}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-admin-muted">Пока нет доступных действий.</p>
      )}
      <p className="text-admin-muted">
        Назначено тестов — {access.topics.length}, ссылок — {access.links.length}.
      </p>
    </section>
  );
}

function toggle<T>(items: T[], id: T) {
  return items.includes(id) ? items.filter((item) => item !== id) : [...items, id];
}

function Choices<T extends string | number>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: { id: T; title: string; hint?: string }[];
  value: T[];
  onChange: (value: T[]) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold">{title}</legend>
      {!options.length && <p className={styles.panel.empty}>Пока ничего нет</p>}
      <div className="grid grid-cols-1 gap-1 sm:max-h-64 sm:grid-cols-2 sm:overflow-y-auto">
        {options.map((option) => (
          <label
            key={option.id}
            className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-2 hover:bg-admin-panel-muted has-checked:bg-admin-info-soft"
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={value.includes(option.id)}
              onChange={() => onChange(toggle(value, option.id))}
            />
            <span className="grid min-w-0 wrap-anywhere">
              {option.title}
              {option.hint && <span className={styles.form.fieldHint}>{option.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AccessFields({
  team,
  access,
  onChange,
}: Props & { onChange: (next: Access) => void }) {
  return (
    <div className="grid grid-cols-1 gap-5 text-sm">
      <section className="grid gap-2">
        <h3 className="font-semibold">Стартовый набор</h3>
        <div className="flex flex-wrap gap-2">
          {Object.entries(presets).map(([name, items]) => (
            <Button
              type="button"
              key={name}
              variant="outline"
              aria-pressed={
                items.length === access.permissions.length &&
                items.every((p) => access.permissions.includes(p))
              }
              className="aria-pressed:border-admin-info aria-pressed:bg-admin-info-soft aria-pressed:text-admin-info-foreground"
              onClick={() => onChange({ ...access, permissions: items })}
            >
              {name}
            </Button>
          ))}
        </div>
        <p className={styles.form.fieldHint}>
          Набор заменит только разрешения. Любой пункт можно изменить.
        </p>
      </section>
      <Choices
        title="Разрешения"
        value={access.permissions}
        options={(Object.keys(permissions) as Permission[]).map((id) => ({
          id,
          title: permissions[id],
        }))}
        onChange={(permissions) => onChange({ ...access, permissions })}
      />
      <div className="grid gap-2 text-admin-muted">
        <p className="flex items-start gap-2">
          <NotebookText className="size-4 shrink-0" />
          Для изменения ссылки назначьте и тест, и саму ссылку.
        </p>
        <p className="flex items-start gap-2">
          <Link2 className="size-4 shrink-0" />
          Для выгрузки нужен просмотр соответствующих данных по назначенной ссылке. Для повтора
          анализа нужен просмотр результатов.
        </p>
      </div>
      <Choices
        title="Тесты"
        value={access.topics}
        options={team.topics.map((item) => ({ ...item, hint: '#' + item.id }))}
        onChange={(topics) => onChange({ ...access, topics })}
      />
      <Choices
        title="Ссылки"
        value={access.links}
        options={team.links.map((item) => ({
          ...item,
          hint: '#' + item.id + ' · тест №' + item.topicId,
        }))}
        onChange={(links) => onChange({ ...access, links })}
      />
      <AccessSummary access={access} team={team} />
    </div>
  );
}
