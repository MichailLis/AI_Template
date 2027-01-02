import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import * as api from '@/shared/api/saas-student';

import { SaasAttempt } from './index';

import type { StudentStartedDto, StudentProgressDto } from '@/shared/api/saas-student';

vi.mock('@/shared/api/saas-student');
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const consent = {
  title: 'Проект',
  versionNumber: 1,
  consentText: 'Согласен на обработку',
  consentVersion: 'first',
};
const progress: StudentProgressDto = {
  title: 'Проект',
  versionNumber: 1,
  revision: 1,
  status: 'IN_PROGRESS',
};
const session: StudentStartedDto = {
  ...progress,
  consentVersion: 'first',
  token: 'tab-only',
  answers: [],
  questions: [
    {
      key: 'Q1',
      title: 'Начало',
      required: true,
      type: 'SINGLE_CHOICE',
      options: [
        { key: 'a', label: 'План' },
        { key: 'b', label: 'Схема' },
      ],
    },
    {
      key: 'Q2',
      title: 'Навыки',
      required: true,
      type: 'MULTI_CHOICE',
      maxChoices: 1,
      options: [
        { key: 'x', label: 'Дизайн' },
        { key: 'y', label: 'Сборка' },
      ],
    },
    {
      key: 'Q3',
      title: 'Интерес',
      required: true,
      type: 'SLIDER',
      min: 0,
      max: 10,
      step: 2,
      options: [],
    },
    { key: 'Q4', title: 'Примечание', required: false, type: 'OPEN_TEXT', options: [] },
  ],
};

async function register(attempt = session) {
  vi.mocked(api.publicConsent).mockResolvedValue(consent);
  vi.mocked(api.publicStart).mockResolvedValue(attempt);
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SaasAttempt code="code" />
    </QueryClientProvider>,
  );
  await user.type(await screen.findByLabelText('Имя'), 'Лена');
  await user.type(screen.getByLabelText('Первая буква фамилии'), 'А');
  await user.type(screen.getByLabelText('Группа или класс'), '9Б');
  const start = screen.getByRole('button', { name: 'Начать тест' });
  await user.click(start);
  expect(api.publicStart).not.toHaveBeenCalled();
  await user.click(screen.getByRole('checkbox'));
  await user.click(start);
  await waitFor(() =>
    expect(api.publicStart).toHaveBeenCalledWith('code', {
      consentAccepted: true,
      consentVersion: 'first',
      studentName: 'Лена',
      studentLastInitial: 'А',
      groupOrClass: '9Б',
    }),
  );
  return user;
}

it('requires fresh consent after a link moves before registration', async () => {
  vi.mocked(api.publicConsent)
    .mockResolvedValueOnce(consent)
    .mockResolvedValueOnce({
      ...consent,
      versionNumber: 2,
      consentVersion: 'second',
      consentText: 'Новые условия',
    });
  vi.mocked(api.publicStart).mockRejectedValueOnce({ status: 409 });
  await register();
  expect(await screen.findByLabelText('Новые условия')).not.toBeChecked();
  expect(screen.getByText('Версия 2')).toBeVisible();
  expect(screen.getByLabelText('Имя')).toHaveValue('Лена');
});

it('serializes autosaves on the original version before finish and only confirms completion', async () => {
  let acknowledge!: (value: StudentProgressDto) => void;
  vi.mocked(api.publicSave)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        acknowledge = resolve;
      }),
    )
    .mockResolvedValueOnce({ ...progress, revision: 3 });
  vi.mocked(api.publicFinish).mockResolvedValue({ ...progress, revision: 4, status: 'COMPLETED' });
  const user = await register();
  await user.click(await screen.findByLabelText('План'));
  await waitFor(() =>
    expect(api.publicSave).toHaveBeenCalledWith('code', {
      token: 'tab-only',
      revision: 1,
      answers: [{ questionKey: 'Q1', choices: ['a'] }],
    }),
  );
  vi.mocked(api.publicConsent).mockResolvedValue({
    ...consent,
    versionNumber: 2,
    consentVersion: 'second',
  });
  await user.click(screen.getByLabelText('Схема'));
  await user.click(screen.getByLabelText('Дизайн'));
  expect(screen.getByLabelText('Сборка')).toBeDisabled();
  const finish = screen.getByRole('button', { name: 'Завершить тест' });
  const slider = screen.getByRole('slider');
  expect(slider).toHaveAttribute('step', '2');
  fireEvent.keyUp(slider, { key: 'Home' });
  expect(finish).toBeDisabled();
  acknowledge({ ...progress, revision: 2 });
  await screen.findByText('Ответы сохранены');
  expect(api.publicSave).toHaveBeenLastCalledWith('code', {
    token: 'tab-only',
    revision: 2,
    answers: [
      { questionKey: 'Q1', choices: ['b'] },
      { questionKey: 'Q2', choices: ['x'] },
      { questionKey: 'Q3', number: 0 },
    ],
  });
  await user.click(finish);
  expect(await screen.findByRole('heading', { name: 'Ответы отправлены' })).toBeVisible();
  expect(api.publicFinish).toHaveBeenCalledWith('code', { token: 'tab-only', revision: 3 });
  expect(api.publicConsent).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Версия 1')).toBeVisible();
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.queryByText('tab-only')).toBeNull();
});

it('preserves local text on a lost write, retries using the session revision and clears an optional answer', async () => {
  vi.mocked(api.publicSave)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...progress, revision: 4 })
    .mockResolvedValueOnce({ ...progress, revision: 5 });
  vi.mocked(api.publicSession).mockResolvedValue({ ...session, revision: 3 });
  const user = await register();
  fireEvent.change(await screen.findByLabelText('Примечание'), { target: { value: 'Текст' } });
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Примечание')).toHaveValue('Текст');
  await user.click(screen.getByRole('button', { name: 'Проверить и сохранить ответы' }));
  await screen.findByText('Ответы сохранены');
  expect(api.publicSession).toHaveBeenCalledWith('code', { token: 'tab-only' });
  expect(api.publicSave).toHaveBeenLastCalledWith('code', {
    token: 'tab-only',
    revision: 3,
    answers: [{ questionKey: 'Q4', text: 'Текст' }],
  });
  await user.click(screen.getByText('Убрать ответ'));
  await waitFor(() =>
    expect(api.publicSave).toHaveBeenLastCalledWith('code', {
      token: 'tab-only',
      revision: 4,
      answers: [{ questionKey: 'Q4' }],
    }),
  );
  expect(screen.getByRole('button', { name: 'Завершить тест' })).toBeDisabled();
});

it('autosaves removal of a required choice but blocks completion', async () => {
  vi.mocked(api.publicSave).mockResolvedValueOnce({ ...progress, revision: 2 });
  const user = await register({
    ...session,
    answers: [
      { questionKey: 'Q1', choices: ['a'] },
      { questionKey: 'Q2', choices: ['x'] },
      { questionKey: 'Q3', number: 0 },
    ],
  });
  const finish = await screen.findByRole('button', { name: 'Завершить тест' });
  expect(finish).toBeEnabled();
  await user.click(screen.getByLabelText('Дизайн'));
  await waitFor(() =>
    expect(api.publicSave).toHaveBeenCalledWith('code', {
      token: 'tab-only',
      revision: 1,
      answers: [{ questionKey: 'Q2' }],
    }),
  );
  expect(finish).toBeDisabled();
});

it('confirms a finish with a lost response from the pinned session without submitting twice', async () => {
  const started: StudentStartedDto = {
    ...session,
    answers: [
      { questionKey: 'Q1', choices: ['b'] },
      { questionKey: 'Q2', choices: ['x'] },
      { questionKey: 'Q3', number: 4 },
    ],
  };
  vi.mocked(api.publicFinish).mockRejectedValueOnce(new Error('offline'));
  vi.mocked(api.publicSession).mockResolvedValue({ ...started, revision: 2, status: 'COMPLETED' });
  const user = await register(started);
  await user.click(await screen.findByRole('button', { name: 'Завершить тест' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Схема')).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Проверить и сохранить ответы' }));
  expect(await screen.findByRole('heading', { name: 'Ответы отправлены' })).toBeVisible();
  expect(api.publicFinish).toHaveBeenCalledTimes(1);
  expect(api.publicSave).not.toHaveBeenCalled();
});
