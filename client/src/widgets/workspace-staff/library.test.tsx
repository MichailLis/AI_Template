import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import * as library from '@/shared/api/saas-library';

import { anna, north, personal, south, team } from './workspace-staff.fixtures';

import { WorkspaceStaff } from './index';

import type { WorkspaceApi } from './index';
import type { DraftDto } from '@/shared/api/saas-library';

vi.mock('@/shared/api/saas-library');
const topic = {
  id: 5,
  slug: 'projects',
  title: 'Проекты',
  draftVersionId: 2,
  draftRevision: 3,
  publishedVersionId: 1,
  publishedVersionNumber: 1,
  archivedAt: null,
};
const draft: DraftDto = {
  topicId: 5,
  versionId: 2,
  versionNumber: 2,
  revision: 3,
  title: 'Проекты',
  visual: false,
  issues: [],
  publishedVersionId: 1,
  sourceTemplateVersionId: 7,
  questions: [
    {
      title: 'Команда?',
      type: 'SINGLE_CHOICE',
      required: true,
      key: 'team',
      options: [
        { key: 'yes', label: 'Да' },
        { key: 'no', label: 'Нет' },
      ],
    },
  ],
};
const link = {
  id: 9,
  topicId: 5,
  currentVersionId: 1,
  shortCode: 'CODE',
  isActive: true,
  archivedAt: null,
};
const button = (name: string) => screen.findByRole('button', { name });
const input = (name: string) => screen.findByLabelText(name);

function setup(staff?: WorkspaceApi['staff']) {
  const api: WorkspaceApi = {
    list: async () => ({
      userId: 31,
      workspaces: [staff ? { ...north, role: 'STAFF' } : north, south],
    }),
    staff: staff ?? (async (slug) => (slug === 'north' ? team : personal)),
    checked: (p) => p,
    invite: vi.fn(),
    change: vi.fn(),
    accept: vi.fn(),
    logout: vi.fn(),
  };
  vi.mocked(library.libraryListTopics).mockResolvedValue([topic]);
  vi.mocked(library.libraryListTemplates).mockResolvedValue([
    { id: 7, title: 'Проекты', versionNumber: 4 },
  ]);
  vi.mocked(library.workspaceListLinks).mockResolvedValue([link]);
  vi.mocked(library.libraryGetDraft).mockResolvedValue(draft);
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/workspaces/north']}>
        <Routes>
          <Route path="/workspaces/:slug?" element={<WorkspaceStaff api={api} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { user, client };
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('copies a template version into the selected tenant and saves ordered options by key', async () => {
  const { user } = setup();
  vi.mocked(library.libraryCopyTemplate).mockResolvedValue(topic);
  vi.mocked(library.librarySaveDraft).mockResolvedValue({ ...draft, revision: 4 });
  await user.click(await button('Библиотека тестов'));
  await user.selectOptions(await input('Шаблон'), '7');
  await user.type(await input('Код теста'), 'projects');
  await user.click(await button('Взять из библиотеки'));
  expect(await input('Название теста')).toHaveValue('Проекты');
  expect(library.libraryCopyTemplate).toHaveBeenCalledWith('north', {
    templateVersionId: 7,
    slug: 'projects',
  });
  await user.click(await button('Вариант 2 вопроса 1 вверх'));
  fireEvent.change(await input('Вариант 1 вопроса 1'), { target: { value: 'Не знаю' } });
  expect(await button('Опубликовать')).toBeDisabled();
  await user.click(await button('Сохранить черновик'));
  await waitFor(() =>
    expect(library.librarySaveDraft).toHaveBeenCalledWith('north', 5, {
      revision: 3,
      title: 'Проекты',
      questions: [
        {
          ...draft.questions[0],
          options: [
            { key: 'no', label: 'Не знаю' },
            { key: 'yes', label: 'Да' },
          ],
        },
      ],
    }),
  );
});

it.each(['Сохранить черновик', 'Опубликовать'])(
  'keeps the editor after a stale %s and reapplies only on request',
  async (action) => {
    const { user } = setup();
    const latest = { ...draft, revision: 4, title: 'Чужое изменение' };
    vi.mocked(library.libraryGetDraft).mockResolvedValueOnce(draft).mockResolvedValue(latest);
    vi.mocked(library.librarySaveDraft).mockResolvedValue({ ...draft, revision: 5 });
    if (action === 'Опубликовать')
      vi.mocked(library.libraryPublishDraft).mockRejectedValue({ status: 409 });
    else vi.mocked(library.librarySaveDraft).mockRejectedValueOnce({ status: 409 });
    await user.click(await button('Библиотека тестов'));
    await user.click(await button('Открыть Проекты'));
    if (action !== 'Опубликовать')
      fireEvent.change(await input('Название теста'), { target: { value: 'Мой текст' } });
    await user.click(await button(action));
    expect(await screen.findByText('Чужое изменение')).toBeVisible();
    expect(await input('Название теста')).toHaveValue(
      action === 'Опубликовать' ? 'Проекты' : 'Мой текст',
    );
    await user.click(await button('Применить мои правки'));
    expect(library.libraryPublishDraft).toHaveBeenCalledTimes(action === 'Опубликовать' ? 1 : 0);
    if (action !== 'Опубликовать') {
      await user.click(await button('Сохранить черновик'));
      await waitFor(() =>
        expect(library.librarySaveDraft).toHaveBeenLastCalledWith(
          'north',
          5,
          expect.objectContaining({ revision: 4, title: 'Мой текст' }),
        ),
      );
    }
  },
);

it('keeps publication and link migration separate and discards data on tenant switch', async () => {
  const { user } = setup();
  const published = {
    ...topic,
    draftVersionId: 3,
    draftRevision: 4,
    publishedVersionId: 2,
    publishedVersionNumber: 2,
  };
  vi.mocked(library.libraryPublishDraft).mockResolvedValue(published);
  vi.mocked(library.libraryListTopics)
    .mockResolvedValueOnce([topic])
    .mockResolvedValue([published]);
  vi.mocked(library.libraryGetDraft)
    .mockResolvedValueOnce(draft)
    .mockResolvedValue({
      ...draft,
      revision: 4,
      versionId: 3,
      versionNumber: 3,
      publishedVersionId: 2,
    });
  vi.mocked(library.libraryMoveLink).mockResolvedValue({ ...link, currentVersionId: 2 });
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  await user.click(await button('Опубликовать'));
  const move = await button('Перевести на версию 2');
  expect(library.libraryPublishDraft).toHaveBeenCalledWith('north', 5, { revision: 3 });
  expect(library.libraryMoveLink).not.toHaveBeenCalled();
  await user.click(move);
  expect(library.libraryMoveLink).toHaveBeenCalledWith('north', 9, { versionId: 2 });
  await user.selectOptions(await input('Кабинет'), 'south');
  expect(await screen.findByText('Елена')).toBeVisible();
  expect(screen.queryByText('CODE')).toBeNull();
  expect(screen.queryByText('Библиотека тестов')).toBeNull();
});

it('does not request ungranted data, closes revoked access and retains edits on network failure', async () => {
  let canEdit = true;
  const { user, client } = setup(async () => ({
    ...personal,
    topics: team.topics,
    members: [{ ...anna, topics: [5], permissions: canEdit ? ['EDIT_TESTS'] : [] }],
  }));
  vi.mocked(library.librarySaveDraft).mockRejectedValue(new Error('offline'));
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  fireEvent.change(await input('Название теста'), { target: { value: 'Правки' } });
  await user.click(await button('Сохранить черновик'));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(await input('Название теста')).toHaveValue('Правки');
  expect(library.workspaceListLinks).not.toHaveBeenCalled();
  expect(library.libraryListTemplates).not.toHaveBeenCalled();
  expect(screen.queryByText('Опубликовать')).toBeNull();
  canEdit = false;
  await act(async () => {
    await client.invalidateQueries();
  });
  await waitFor(() => expect(screen.queryByDisplayValue('Правки')).toBeNull());
});
it('issues a public link with an isolated student tab and no automatic migration', async () => {
  const { user } = setup();
  vi.mocked(library.workspaceListLinks).mockResolvedValueOnce([]);
  vi.mocked(library.workspaceCreateLink).mockResolvedValue(link);
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  await user.click(await button('Выпустить ссылку'));
  expect(library.workspaceCreateLink).toHaveBeenCalledWith('north', { topicId: 5 });
  const anchor = await screen.findByRole('link', { name: 'CODE' });
  expect(anchor).toHaveAttribute('href', '/t/CODE/start');
  expect(anchor).toHaveAttribute('target', '_blank');
  expect(anchor).toHaveAttribute('rel', 'noopener noreferrer');
  expect(library.libraryMoveLink).not.toHaveBeenCalled();
});

it('retries fetching the next draft without repeating a successful publication', async () => {
  const { user } = setup();
  vi.mocked(library.libraryPublishDraft).mockResolvedValue(topic);
  vi.mocked(library.libraryGetDraft)
    .mockResolvedValueOnce(draft)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ ...draft, versionNumber: 3, revision: 4 });
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  await user.click(await button('Опубликовать'));
  await user.click(await button('Загрузить новый черновик'));
  expect(await screen.findByText('Черновик · версия 3')).toBeVisible();
  expect(library.libraryPublishDraft).toHaveBeenCalledTimes(1);
});

it('retains the editor when issuing a link adds a staff assignment', async () => {
  let assigned = false;
  const { user } = setup(async () => ({
    ...personal,
    topics: team.topics,
    members: [
      {
        ...anna,
        topics: [5],
        links: assigned ? [9] : [],
        revision: assigned ? 12 : 11,
        permissions: ['EDIT_TESTS', 'MANAGE_LINKS'],
      },
    ],
  }));
  vi.mocked(library.workspaceCreateLink).mockImplementation(async () => {
    assigned = true;
    return link;
  });
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  fireEvent.change(await input('Название теста'), { target: { value: 'Рабочая версия' } });
  await user.click(await button('Выпустить ссылку'));
  expect(await screen.findByRole('link', { name: 'CODE' })).toBeVisible();
  expect(await input('Название теста')).toHaveValue('Рабочая версия');
});

it('preserves local changes through a transient draft refetch failure but drops them on 403', async () => {
  const { user, client } = setup();
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  fireEvent.change(await input('Название теста'), { target: { value: 'В работе' } });
  vi.mocked(library.libraryGetDraft)
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce({ status: 403 });
  await act(async () => {
    await client.invalidateQueries();
  });
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByLabelText('Название теста')).toHaveValue('В работе');
  await user.click(await button('Повторить'));
  await waitFor(() => expect(screen.queryByDisplayValue('В работе')).toBeNull());
});

it('lets a publisher reload a stale revision without requesting edit access', async () => {
  const { user } = setup(async () => ({
    ...personal,
    topics: team.topics,
    members: [{ ...anna, topics: [5], permissions: ['PUBLISH_TESTS'] }],
  }));
  vi.mocked(library.libraryListTopics)
    .mockResolvedValueOnce([topic])
    .mockResolvedValue([{ ...topic, draftRevision: 4 }]);
  vi.mocked(library.libraryPublishDraft)
    .mockRejectedValueOnce({ status: 409 })
    .mockResolvedValue(topic);
  await user.click(await button('Библиотека тестов'));
  await user.click(await button('Открыть Проекты'));
  await user.click(await button('Опубликовать'));
  await user.click(await button('Обновить'));
  expect(await screen.findByText('Ревизия 4')).toBeVisible();
  expect(library.libraryGetDraft).not.toHaveBeenCalled();
  expect(library.libraryPublishDraft).toHaveBeenCalledTimes(1);
  await user.click(await button('Опубликовать'));
  expect(library.libraryPublishDraft).toHaveBeenLastCalledWith('north', 5, { revision: 4 });
});
