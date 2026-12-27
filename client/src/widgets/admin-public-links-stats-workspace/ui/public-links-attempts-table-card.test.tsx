import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PublicLinksAttemptsTableCard } from './public-links-attempts-table-card';

describe('PublicLinksAttemptsTableCard', () => {
  afterEach(cleanup);

  it('keeps the table to six columns and moves completion timing into the attempt card', () => {
    render(
      <PublicLinksAttemptsTableCard
        selectedPublicLink={{ id: 1 }}
        publicAttempts={[
          {
            attemptId: 301,
            attemptNumber: 7,
            status: 'COMPLETED',
            analysisStatus: 'READY',
            analysisResultKind: 'AI',
            llmStatus: null,
            entryProfileMode: 'EDUCATION',
            studentName: 'Мария',
            studentLastInitial: 'К',
            studentMiddleInitial: 'П',
            educationOrganization: 'Лицей №1',
            groupOrClass: 'ИС-21',
            studentGender: null,
            studentAge: null,
            studentResidence: null,
            studentEducationLevel: null,
            startedAt: '2026-05-18T08:30:00.000Z',
            finishedAt: '2026-05-18T08:45:00.000Z',
            expiresAt: '2026-05-18T09:30:00.000Z',
          },
        ]}
        isLoading={false}
        isFetching={false}
        page={1}
        total={1}
        totalPages={1}
        pageSize={10}
        formatDateTime={(v) => v ?? '—'}
        onOpenAttemptDetails={vi.fn()}
        onPageSizeChange={vi.fn()}
        onPreviousPage={vi.fn()}
        onNextPage={vi.fn()}
        sortBy="startedAt"
        sortOrder="desc"
        onSortChange={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('columnheader')).toHaveLength(7);
    expect(
      screen.queryByRole('columnheader', { name: 'Завершение работы' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Истекает через' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Детали профиля' })).not.toBeInTheDocument();

    expect(screen.getByText('#7')).toBeInTheDocument();
    expect(screen.getByText('ID 301')).toBeInTheDocument();
    expect(screen.getByText('К.П. • Лицей №1 • ИС-21')).toBeInTheDocument();
  });

  const buildAttempt = (attemptId: number, attemptNumber: number, startedAt: string) => ({
    attemptId,
    attemptNumber,
    status: 'COMPLETED',
    analysisStatus: 'READY',
    analysisResultKind: 'AI',
    llmStatus: null,
    entryProfileMode: 'EDUCATION' as const,
    studentName: `Студент ${attemptNumber}`,
    studentLastInitial: null,
    studentMiddleInitial: null,
    educationOrganization: null,
    groupOrClass: null,
    studentGender: null,
    studentAge: null,
    studentResidence: null,
    studentEducationLevel: null,
    startedAt,
    finishedAt: null,
    expiresAt: null,
  });

  const renderTable = (overrides: Record<string, unknown> = {}) =>
    render(
      <PublicLinksAttemptsTableCard
        selectedPublicLink={{ id: 1 }}
        publicAttempts={[
          buildAttempt(401, 1, '2026-05-18T08:00:00.000Z'),
          buildAttempt(402, 2, '2026-05-18T10:00:00.000Z'),
        ]}
        isLoading={false}
        isFetching={false}
        page={1}
        total={2}
        totalPages={1}
        pageSize={10}
        formatDateTime={(v) => v ?? '—'}
        onOpenAttemptDetails={vi.fn()}
        onPageSizeChange={vi.fn()}
        onPreviousPage={vi.fn()}
        onNextPage={vi.fn()}
        sortBy="startedAt"
        sortOrder="desc"
        onSortChange={vi.fn()}
        {...overrides}
      />,
    );

  it('reports the sort field to the caller and marks the active column', async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    renderTable({ onSortChange, sortBy: 'attemptNumber', sortOrder: 'asc' });

    expect(screen.getByRole('columnheader', { name: /Попытка/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );

    await user.click(screen.getByRole('button', { name: 'Студент' }));
    await user.click(screen.getByRole('button', { name: /Начало и время/ }));

    expect(onSortChange).toHaveBeenNthCalledWith(1, 'studentName');
    expect(onSortChange).toHaveBeenNthCalledWith(2, 'startedAt');
  });

  it('keeps the rows in the order the server returned them', () => {
    renderTable({ sortBy: 'startedAt', sortOrder: 'desc' });

    expect(screen.getAllByText(/^#\d+$/).map((element) => element.textContent)).toEqual([
      '#1',
      '#2',
    ]);
  });

  it('shows the toolbar and a filter-specific empty message', () => {
    renderTable({
      publicAttempts: [],
      total: 0,
      hasActiveFilters: true,
      toolbar: <input aria-label="Поиск по прохождениям" />,
    });

    expect(screen.getByLabelText('Поиск по прохождениям')).toBeInTheDocument();
    expect(screen.getByText(/ничего не найдено/)).toBeInTheDocument();
  });

  it('opens the analysis from a row click and the answers from the row button', async () => {
    const user = userEvent.setup();
    const onOpenAttemptDetails = vi.fn();
    renderTable({ onOpenAttemptDetails });

    await user.click(screen.getByText('Студент 1'));
    expect(onOpenAttemptDetails).toHaveBeenLastCalledWith(401, 'analysis');

    await user.click(screen.getAllByRole('button', { name: 'Ответы' })[0]);
    expect(onOpenAttemptDetails).toHaveBeenLastCalledWith(401, 'answers');
    expect(onOpenAttemptDetails).toHaveBeenCalledTimes(2);
  });

  it('reports the page size back to the caller', async () => {
    const user = userEvent.setup();
    const onPageSizeChange = vi.fn();
    renderTable({ onPageSizeChange });

    await user.selectOptions(screen.getByLabelText('Строк на странице'), '25');

    expect(onPageSizeChange).toHaveBeenCalledWith(25);
  });
});
