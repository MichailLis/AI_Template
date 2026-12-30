import { ShieldCheck, SlidersHorizontal, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { adminBadgeClassNames, adminClassNames as styles } from '@/shared/ui/admin-design-tokens';
import { Button } from '@/shared/ui/button';

import { AccessSummary } from './access-fields';
import { MemberEditor } from './member-editor';

import type { Change, Member, Team, Workspace, WorkspaceApi } from '../model/types';

type Props = {
  refresh: (reset?: boolean) => Promise<void>;
  team: Team;
  error: string;
  setError: (value: string) => void;
  self: Member;
  api: WorkspaceApi;
  workspace: Workspace;
};

function PersonalAccess({
  self,
  team,
  leave,
}: Pick<Props, 'self' | 'team'> & { leave: () => void }) {
  const tests = team.topics.filter((topic) => self.topics.includes(topic.id));
  const links = team.links.filter((link) => self.links.includes(link.id));
  return (
    <section className="grid gap-5 rounded-xl border border-admin-border bg-admin-panel p-5 shadow-xs">
      <div className="grid gap-1 wrap-anywhere">
        <h2 className="text-xl font-semibold">{self.name || self.email}</h2>
        <p className="text-sm text-admin-muted">{self.email} · Сотрудник</p>
      </div>
      <AccessSummary access={self} team={team} />
      <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div>
          <h3 className="mb-2 font-semibold">Мои тесты</h3>
          {!tests.length && <p className="text-admin-muted">Тесты не назначены</p>}
          {tests.map((item) => (
            <p className="wrap-anywhere" key={item.id}>
              {item.title} · №{item.id}
            </p>
          ))}
        </div>
        <div>
          <h3 className="mb-2 font-semibold">Мои ссылки</h3>
          {!links.length && <p className="text-admin-muted">Ссылки не назначены</p>}
          {links.map((item) => (
            <p className="wrap-anywhere" key={item.id}>
              {item.title} · №{item.id}
            </p>
          ))}
        </div>
      </div>
      <Button className="justify-self-start" variant="outline" onClick={leave}>
        Покинуть кабинет
      </Button>
    </section>
  );
}

function MemberRow({
  member,
  self,
  protectedAdmin,
  onEdit,
}: {
  member: Member;
  self: boolean;
  protectedAdmin: boolean;
  onEdit: () => void;
}) {
  const admin = member.role === 'ADMIN';
  return (
    <li className="flex flex-wrap items-center gap-3 p-4 sm:px-6">
      <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
        <span
          className="grid size-10 shrink-0 place-items-center rounded-full bg-admin-panel-muted text-sm font-semibold text-admin-muted"
          aria-hidden="true"
        >
          {(member.name || member.email).slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 wrap-anywhere">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{member.name || member.email}</h2>
            {self && <span className={adminBadgeClassNames.pillNeutral}>Вы</span>}
          </div>
          {member.name && <p className="text-sm text-admin-muted">{member.email}</p>}
        </div>
      </div>
      <div className="grid min-w-36 gap-1 text-sm sm:w-48">
        <span className="flex items-center gap-1.5 font-medium">
          {admin && <ShieldCheck className="size-4 text-admin-accent" />}
          {admin ? 'Администратор' : 'Сотрудник'}
        </span>
        <span className="text-xs text-admin-muted">
          {admin
            ? 'Полный доступ'
            : 'Тестов — ' + member.topics.length + ' · Ссылок — ' + member.links.length}
        </span>
      </div>
      {protectedAdmin ? (
        <p className="w-32 text-xs text-admin-muted">Единственный администратор</p>
      ) : (
        <Button
          variant="outline"
          className="w-32"
          aria-label={'Настроить права — ' + (member.name || member.email)}
          onClick={onEdit}
        >
          <SlidersHorizontal />
          Настроить
        </Button>
      )}
    </li>
  );
}

type Editor = 'invite' | Pick<Member, 'id' | 'revision'>;
function errorMessage(error: unknown, invite: boolean) {
  if (typeof error === 'object' && error && 'status' in error && error.status === 409) {
    return invite
      ? 'Проверьте, нет ли у получателя доступа к кабинету.'
      : 'Не удалось сохранить изменения. Список обновлён. Проверьте права и убедитесь, что останется хотя бы один администратор.';
  }
  return 'Не удалось сохранить изменения. Проверьте доступ и повторите попытку.';
}

export function StaffView({ api, self, team, workspace, refresh, error, setError }: Props) {
  const [editor, setEditor] = useState<Editor>();

  const navigate = useNavigate();
  const admin = self.role === 'ADMIN';
  const singleAdmin = team.members.filter((item) => item.role === 'ADMIN').length === 1;
  const target =
    editor && editor !== 'invite'
      ? team.members.find((item) => item.id === editor.id && item.revision === editor.revision)
      : undefined;
  const stale =
    editor && editor !== 'invite' && (!target || (target.role === 'ADMIN' && singleAdmin));

  function open(member?: Member) {
    setError('');
    setEditor(member ? { id: member.id, revision: member.revision } : 'invite');
  }
  function changed(action: Change['action']) {
    setEditor(undefined);
    if (action === 'leave') void navigate('/workspaces', { replace: true });
    void refresh(target?.id === self.id);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          {admin ? 'Сотрудники' : 'Мой доступ'}
        </h1>
        {admin && (
          <Button onClick={() => open()}>
            <UserPlus />
            Пригласить
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className={styles.panel.warningInline}>
          {error}
        </p>
      )}
      {stale && (
        <p role="alert" className={styles.panel.warningInline}>
          Права уже изменились. Откройте настройки заново.
        </p>
      )}
      {admin ? (
        <ul className="divide-y divide-admin-border rounded-xl border border-admin-border bg-admin-panel shadow-xs">
          {team.members.map((item) => (
            <MemberRow
              key={item.id}
              member={item}
              self={item.id === self.id}
              protectedAdmin={singleAdmin && item.role === 'ADMIN'}
              onEdit={() => open(item)}
            />
          ))}
        </ul>
      ) : (
        <PersonalAccess self={self} team={team} leave={() => open(self)} />
      )}
      {editor && !stale && (
        <MemberEditor
          api={api}
          slug={workspace.slug}
          team={team}
          member={target}
          onClose={() => setEditor(undefined)}
          onChanged={changed}
          onError={(err) => {
            setEditor(undefined);
            setError(errorMessage(err, editor === 'invite'));
            void refresh(true);
          }}
        />
      )}
    </>
  );
}
