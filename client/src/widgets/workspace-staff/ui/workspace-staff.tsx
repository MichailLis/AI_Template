import { ArrowUpRight, Building2, KeyRound, LogOut } from 'lucide-react';
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { adminClassNames as styles } from '@/shared/ui/admin-design-tokens';
import { AdminSelectField } from '@/shared/ui/admin-select-field';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

import { useAcceptInvitation, useLogout } from '../model/actions';
import { rights } from '../model/library';
import { useDirectory, useTeam } from '../model/workspaces';

import { LibraryView } from './library-view';
import { StaffView } from './staff-view';

import type { Workspace, WorkspaceApi } from '../model/types';

type Props = { api: WorkspaceApi };
type ScopedProps = Props & { refresh: (reset?: boolean) => Promise<void> };
const path = (slug: string) => (slug ? '/workspaces/' + encodeURIComponent(slug) : '/workspaces');

function Invitation({ api, refresh }: ScopedProps) {
  const navigate = useNavigate();
  const codeId = useId();
  const { failed, pending, submit } = useAcceptInvitation(
    api,
    refresh,
    (slug) => void navigate(path(slug)),
  );
  return (
    <form
      className="grid gap-3 rounded-xl border border-admin-border bg-admin-panel p-5 shadow-xs"
      onSubmit={(event) => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get('code')).trim();
        if (!code || pending) return;
        event.currentTarget.reset();
        submit(code);
      }}
    >
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <KeyRound className="size-5 text-admin-accent" />
        Присоединиться
      </h2>
      <p className="text-sm text-admin-muted">Используйте код, выданный для вашей почты.</p>
      <label htmlFor={codeId} className="grid gap-1.5 text-sm font-medium">
        Код приглашения
        <Input
          id={codeId}
          type="password"
          autoComplete="off"
          name="code"
          required
          disabled={pending}
        />
      </label>
      {failed && (
        <p role="alert" className={styles.panel.dangerInline}>
          Не удалось принять приглашение. Проверьте код и адрес учётной записи.
        </p>
      )}
      <Button disabled={pending}>Принять приглашение</Button>
    </form>
  );
}

function Directory({ api, refresh, workspaces }: ScopedProps & { workspaces: Workspace[] }) {
  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_20rem]">
      <section className="grid min-w-0 gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Мои кабинеты</h1>
        {!workspaces.length && (
          <p className="text-admin-muted">
            Кабинетов пока нет. Примите приглашение, чтобы открыть первый кабинет.
          </p>
        )}
        {workspaces.map((item) => (
          <Link
            className="flex items-center gap-3 rounded-xl border border-admin-border bg-admin-panel p-4 shadow-xs transition hover:border-admin-accent hover:shadow-sm"
            key={item.id}
            to={path(item.slug)}
          >
            <Building2 className="size-9 shrink-0 rounded-lg bg-admin-accent-soft p-2 text-admin-accent" />
            <span className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
              <strong className="font-semibold">{item.name}</strong>
              <span className="text-sm text-admin-muted">
                {item.role === 'ADMIN' ? 'Администратор' : 'Сотрудник'} · {item.slug}
              </span>
            </span>
            <ArrowUpRight className="size-4 shrink-0 text-admin-muted" />
          </Link>
        ))}
      </section>
      <Invitation api={api} refresh={refresh} />
    </div>
  );
}

function Retry({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className={styles.panel.warningInline}>
      Не удалось загрузить данные. Проверьте доступ и соединение.{' '}
      <Button variant="link" onClick={retry}>
        Повторить
      </Button>
    </div>
  );
}

function ActiveWorkspace({
  api,
  userId,
  workspace,
  refresh,
}: ScopedProps & { userId: number; workspace: Workspace }) {
  const [notice, setNotice] = useState('');
  const [library, setLibrary] = useState(false);
  const team = useTeam(api, userId, workspace);
  if (team.isPending || !team.isFetchedAfterMount) return <p role="status">Загружаем права…</p>;
  const self = team.data?.members.find((m) => m.id === team.data?.selfId);
  if (!team.data || !self || self.role !== workspace.role)
    return <Retry retry={() => void team.refetch()} />;
  const visible = rights(self).visible;
  const showLibrary = library && visible;
  function denied() {
    setLibrary(false);
    setNotice('Доступ к тесту изменился. Проверьте права в кабинете.');
    void refresh(true);
  }
  return (
    <>
      {visible && (
        <nav aria-label="Разделы кабинета" className={styles.toolbar.tabs}>
          <Button
            variant="ghost"
            size="sm"
            className={showLibrary ? styles.toolbar.inactiveTab : styles.toolbar.activeTab}
            aria-pressed={!showLibrary}
            onClick={() => setLibrary(false)}
          >
            Права доступа
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={showLibrary ? styles.toolbar.activeTab : styles.toolbar.inactiveTab}
            aria-pressed={showLibrary}
            onClick={() => setLibrary(true)}
          >
            Библиотека тестов
          </Button>
        </nav>
      )}
      {showLibrary ? (
        <LibraryView key={self.id} scope={{ workspace, userId, self, api, refresh, denied }} />
      ) : (
        <StaffView
          key={self.id + ':' + self.revision}
          api={api}
          refresh={refresh}
          error={notice}
          setError={setNotice}
          team={team.data}
          self={self}
          workspace={workspace}
        />
      )}
    </>
  );
}

function Workspaces({ api }: Props) {
  const { directory, refresh } = useDirectory(api);
  const { slug } = useParams();
  const navigate = useNavigate();
  if (directory.isPending || !directory.isFetchedAfterMount)
    return <p role="status">Загружаем кабинеты…</p>;
  if (!directory.data) return <Retry retry={() => void directory.refetch()} />;
  const { workspaces, userId } = directory.data;
  const active = workspaces.find((item) => item.slug === slug);
  if (!active)
    return (
      <>
        {slug && (
          <p role="alert" className={styles.panel.warningInline}>
            Кабинет недоступен. Выберите другой или примите приглашение.
          </p>
        )}
        <Directory refresh={refresh} key={userId} api={api} workspaces={workspaces} />
      </>
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <AdminSelectField
          aria-label="Кабинет"
          className="max-w-sm font-medium"
          value={active.slug}
          onChange={(event) => void navigate(path(event.target.value))}
        >
          {workspaces.map((item) => (
            <option key={item.id} value={item.slug}>
              {item.name} · {item.slug}
            </option>
          ))}
        </AdminSelectField>
        <Button variant="link" className="px-0" asChild>
          <Link to="/workspaces">Все кабинеты и приглашения</Link>
        </Button>
      </div>
      <ActiveWorkspace
        key={[userId, active.id, active.role].join(':')}
        api={api}
        refresh={refresh}
        userId={userId}
        workspace={active}
      />
    </>
  );
}

export function WorkspaceStaff({ api }: Props) {
  const logout = useLogout(api);
  return (
    <div className={styles.shell.root}>
      <header className={styles.header.root}>
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <Link className="flex items-center gap-2 font-semibold" to="/workspaces">
            <Building2 className="size-8 rounded-lg bg-primary p-1.5 text-primary-foreground" />
            Кабинеты
          </Link>
          <Button variant="ghost" onClick={logout.signOut} disabled={logout.pending}>
            <LogOut />
            Выйти
          </Button>
        </div>
      </header>
      <div className="mx-auto grid max-w-5xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 sm:py-10">
        {logout.failed && (
          <p role="alert" className={styles.panel.dangerInline}>
            Не удалось выйти. Попробуйте ещё раз.
          </p>
        )}
        {logout.visible && <Workspaces api={api} />}
      </div>
    </div>
  );
}
