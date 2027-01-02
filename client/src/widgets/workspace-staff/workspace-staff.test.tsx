import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { admin, anna, north, personal, south, team } from './workspace-staff.fixtures';

import { WorkspaceStaff } from './index';

import type { WorkspaceApi } from './index';
import type { Staff } from './workspace-staff.fixtures';

function setup(overrides: Partial<WorkspaceApi> = {}, path = '/workspaces/north') {
  const api: WorkspaceApi = {
    checked: (promise) => promise,
    list: async () => ({ userId: 31, workspaces: [north, south] }),
    staff: async (slug) => (slug === 'north' ? team : personal),
    change: vi.fn(),
    invite: vi.fn(),
    accept: vi.fn(),
    logout: vi.fn(),
    ...overrides,
  };
  const client = new QueryClient();
  const user = userEvent.setup();
  let navigate!: ReturnType<typeof useNavigate>;
  function WorkspaceRoute() {
    navigate = useNavigate();
    return <WorkspaceStaff api={api} />;
  }
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/workspaces/:slug?" element={<WorkspaceRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    api,
    client,
    user,
    go: (path: string) =>
      act(async () => {
        await navigate(path);
      }),
  };
}

afterEach(cleanup);

it('cancels the old tenant request and ignores its late result after switching', async () => {
  let complete!: (v: Staff) => void;
  let previous!: AbortSignal;
  const { client, user } = setup({
    staff: async (slug, signal) => {
      if (slug === 'south') return personal;
      previous = signal;
      return new Promise<Staff>((resolve) => {
        complete = resolve;
      });
    },
  });
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Кабинет' }), 'south');
  expect(await screen.findByText('Елена')).toBeVisible();
  expect(previous.aborted).toBe(true);
  await act(async () => complete(team));
  expect(screen.queryByText('Мария')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Пригласить/ })).not.toBeInTheDocument();
  expect(
    client
      .getQueryCache()
      .getAll()
      .some((q) => q.queryKey.includes(31) && q.queryKey.includes(29)),
  ).toBe(true);
  await waitFor(() =>
    expect(
      client
        .getQueryCache()
        .getAll()
        .some((q) => q.queryKey.includes(17)),
    ).toBe(false),
  );
});

it('drops private drafts when navigating away and back to the same group name', async () => {
  const { user, go } = setup();
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  await user.type(screen.getByLabelText('Электронная почта'), 'secret@example.org');
  await go('/workspaces/south');
  expect(await screen.findByText('Елена')).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await go('/workspaces/north');
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  expect(screen.getByLabelText('Электронная почта')).toHaveValue('');
});

it('accepts a code before the user has any membership and visits the returned tenant', async () => {
  let joined = false;
  const { user, api } = setup(
    {
      list: async () => ({ userId: 31, workspaces: joined ? [north] : [] }),
      accept: vi.fn(async () => {
        joined = true;
        return { slug: 'north' };
      }),
    },
    '/workspaces',
  );
  await user.type(await screen.findByLabelText('Код приглашения'), '  abc  ');
  await user.click(screen.getByRole('button', { name: 'Принять приглашение' }));
  expect(await screen.findByText('Мария')).toBeVisible();
  expect(api.accept).toHaveBeenCalledWith('abc');
});

it('invites by copying a preset, editing individual permissions and assigning resources', async () => {
  const { user, api } = setup({ invite: vi.fn(async () => ({ token: 'single-use' })) });
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByLabelText('Электронная почта'), 'new@example.org');
  await user.click(dialog.getByRole('button', { name: 'Педагог' }));
  await user.click(dialog.getByLabelText('Создавать тесты'));
  await user.click(dialog.getByLabelText(/Профориентация/));
  await user.click(dialog.getByLabelText(/ИС-21/));
  await user.click(dialog.getByRole('button', { name: 'Создать приглашение' }));
  expect(await dialog.findByDisplayValue('single-use')).toBeVisible();
  expect(api.invite).toHaveBeenCalledWith('north', {
    email: 'new@example.org',
    access: {
      permissions: [
        'EDIT_TESTS',
        'PUBLISH_TESTS',
        'MANAGE_LINKS',
        'VIEW_SUMMARIES',
        'VIEW_RESULTS',
      ],
      topics: [5],
      links: [9],
    },
  });
  await user.click(dialog.getByRole('button', { name: 'Скопировать код' }));
  expect(await navigator.clipboard.readText()).toBe('single-use');
  await user.click(dialog.getByRole('button', { name: 'Готово' }));
  expect(screen.queryByDisplayValue('single-use')).not.toBeInTheDocument();
});

it('previews effective rights, submits the original revision, then discards a conflicting edit', async () => {
  const updated = { ...anna, revision: 12, permissions: ['VIEW_SUMMARIES'] };
  const { user, api } = setup({
    staff: vi
      .fn()
      .mockResolvedValueOnce(team)
      .mockResolvedValue({ ...team, members: [admin, updated] }),
    change: vi.fn().mockRejectedValue({ status: 409 }),
  });
  await user.click(await screen.findByRole('button', { name: /Настроить.*Анна/ }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('Выгрузка результатов')).toBeVisible();
  expect(dialog.getByText('Повтор анализа')).toBeVisible();
  await user.click(dialog.getByLabelText('Смотреть результаты'));
  expect(dialog.queryByText('Выгрузка результатов')).not.toBeInTheDocument();
  expect(dialog.queryByText('Повтор анализа')).not.toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Сохранить' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/обнов/i);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(api.change).toHaveBeenCalledWith('north', {
    action: 'edit',
    membershipId: 7,
    revision: 11,
    access: { permissions: ['EXPORT_REPORTS', 'RETRY_ANALYSIS'], topics: [], links: [9] },
  });
  await user.click(await screen.findByRole('button', { name: /Настроить.*Анна/ }));
  expect(screen.getByLabelText('Смотреть сводки')).toBeChecked();
  expect(screen.getByLabelText('Выгружать отчёты')).not.toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  expect(api.change).toHaveBeenLastCalledWith('north', expect.objectContaining({ revision: 12 }));
});

it('hides revoked rights on refresh, including report export, without another login', async () => {
  let data = personal;
  const { client } = setup({ staff: async () => data }, '/workspaces/south');
  expect(await screen.findByText('Выгрузка результатов')).toBeVisible();
  data = {
    ...data,
    members: [{ ...data.members[0], revision: 12, permissions: ['EXPORT_REPORTS'] }],
  };
  await act(async () => {
    await client.invalidateQueries();
  });
  await waitFor(() => expect(screen.queryByText('Выгрузка результатов')).not.toBeInTheDocument());
  expect(screen.getByText('Елена')).toBeVisible();
});

it('removes private data and editor on a background access failure', async () => {
  const { client, user } = setup({
    staff: vi.fn().mockResolvedValueOnce(team).mockRejectedValue({ status: 403 }),
  });
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  await act(async () => {
    await client.invalidateQueries();
  });
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(JSON.stringify(client.getQueriesData({}))).not.toContain('a@example.org');
});

it('never renders a response from a different account in an existing tenant', async () => {
  setup({ staff: async () => ({ ...team, userId: 76 }) });
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText('Мария')).not.toBeInTheDocument();
});

it.each([
  ['Назначить администратором', 'promote'],
  ['Отозвать доступ', 'revoke'],
])('requires explicit confirmation to %s', async (label, action) => {
  const { user, api } = setup();
  await user.click(await screen.findByRole('button', { name: /Настроить.*Анна/ }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: label }));
  expect(api.change).not.toHaveBeenCalled();
  await user.click(dialog.getByRole('button', { name: 'Подтвердить' }));
  expect(api.change).toHaveBeenCalledWith('north', { action, membershipId: 7, revision: 11 });
});

it('protects the last admin and allows demotion with a fresh access set once a colleague is promoted', async () => {
  let data = team;
  const { client, user, api } = setup({ staff: async () => data });
  expect(await screen.findByText('Мария')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Настроить.*Мария/ })).not.toBeInTheDocument();
  data = { ...data, members: [admin, { ...admin, id: 8, name: 'Павел', email: 'p@example.org' }] };
  await act(async () => {
    await client.invalidateQueries();
  });
  await user.click(await screen.findByRole('button', { name: /Настроить.*Павел/ }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Наблюдатель' }));
  await user.click(dialog.getByRole('button', { name: 'Сделать сотрудником' }));
  expect(api.change).toHaveBeenCalledWith('north', {
    action: 'demote',
    membershipId: 8,
    revision: 1,
    access: {
      permissions: ['VIEW_SUMMARIES'],
      topics: [],
      links: [],
    },
  });
});

it('leaves only the selected account membership after confirmation', async () => {
  const { user, api } = setup({}, '/workspaces/south');
  await user.click(await screen.findByRole('button', { name: 'Покинуть кабинет' }));
  await user.click(screen.getByRole('button', { name: 'Подтвердить' }));
  expect(api.change).toHaveBeenCalledWith('south', {
    action: 'leave',
    membershipId: 7,
    revision: 11,
  });
  expect(await screen.findByLabelText('Код приглашения')).toBeVisible();
});

it('clears private results during logout', async () => {
  const { user, client } = setup({ logout: async () => new Promise(() => {}) });
  expect(await screen.findByText('Мария')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Выйти' }));
  await waitFor(() => expect(client.getQueriesData({})).toHaveLength(0));
  expect(screen.queryByText('Мария')).not.toBeInTheDocument();
});

it('discards rejected invitation codes from both the input and mutation history', async () => {
  const { client, user } = setup(
    { accept: vi.fn().mockRejectedValue({ status: 403 }) },
    '/workspaces',
  );
  await user.type(await screen.findByLabelText('Код приглашения'), 'secret-abc');
  await user.click(screen.getByRole('button', { name: 'Принять приглашение' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByLabelText('Код приглашения')).toHaveValue('');
  await waitFor(() =>
    expect(
      client
        .getMutationCache()
        .getAll()
        .map((m) => m.state.variables),
    ).not.toContain('secret-abc'),
  );
});

it('refreshes cross-tab changes and drops a revoked workspace without switching the route', async () => {
  let authorized = true;
  const { user } = setup({
    list: async () => ({ userId: 31, workspaces: authorized ? [north, south] : [south] }),
  });
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  authorized = false;
  const otherTab = new BroadcastChannel('workspace-memberships');
  try {
    otherTab.postMessage('refresh');
    expect(await screen.findByLabelText('Код приглашения')).toBeVisible();
    expect(screen.queryByText('Мария')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  } finally {
    otherTab.close();
  }
});

it('removes previously authorized data before awaiting a slow refresh after denied changes', async () => {
  const { user } = setup({
    staff: vi
      .fn()
      .mockResolvedValueOnce(team)
      .mockReturnValue(new Promise(() => {})),
    change: vi.fn().mockRejectedValue({ status: 403 }),
  });
  await user.click(await screen.findByRole('button', { name: /Настроить.*Анна/ }));
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(screen.queryByText('Мария')).not.toBeInTheDocument());
});

it('closes the self-demotion editor if the other admin leaves while it is open', async () => {
  let data: Staff = { ...team, members: [admin, { ...admin, id: 8, name: 'Павел' }] };
  const { client, user } = setup({ staff: async () => data });
  await user.click(await screen.findByRole('button', { name: /Настроить.*Мария/ }));
  data = team;
  await act(async () => {
    await client.invalidateQueries();
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('keeps a visible retry explanation after a failed save and successful reload', async () => {
  const { user } = setup({
    staff: async () => new Promise((resolve) => setTimeout(() => resolve(team), 25)),
    change: vi.fn().mockRejectedValue({ status: 400 }),
  });
  await user.click(await screen.findByRole('button', { name: /Настроить.*Анна/ }));
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  expect(await screen.findByText('Мария')).toBeVisible();
  expect(await screen.findByRole('alert')).toBeVisible();
});

it('clears invitation email and grants after a conflict with an existing membership', async () => {
  const { user } = setup({ invite: vi.fn().mockRejectedValue({ status: 409 }) });
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  await user.type(screen.getByLabelText('Электронная почта'), 'taken@example.org');
  await user.click(screen.getByRole('button', { name: 'Педагог' }));
  await user.click(screen.getByRole('button', { name: 'Создать приглашение' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/получателя/i);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'Пригласить' }));
  expect(screen.getByLabelText('Электронная почта')).toHaveValue('');
  expect(screen.getByLabelText('Смотреть результаты')).not.toBeChecked();
});
