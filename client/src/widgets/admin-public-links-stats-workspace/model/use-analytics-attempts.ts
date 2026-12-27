import { useEffect, useState } from 'react';

import { useDeletePublicLinkAttempt, useRestartAnalysis } from '@/features/manage-attempt';
import { testsAdminAttemptsControllerExportPublicLinkAttempts } from '@/shared/api/generated/tests/tests';
import { getBrowserTimeZone } from '@/shared/lib/date-format';

import { downloadTestAnalyticsBlob } from '../lib/test-analytics-download';

import { useAttemptDetail, usePaginatedPublicAttempts } from './use-admin-public-links-attempts';

import type { AttemptsListFilters } from './use-admin-public-links-attempts';

export interface AnalyticsAttemptsOptions {
  selectedPublicLink: { id: number; shortCode?: string } | null;
  effectivePublicLinkId: number | null;
  effectiveTopicId: number | null;
  attemptsPage: number;
  attemptsLimit: number;
  setAttemptsPage: (updater: (previous: number) => number) => void;
  setAttemptsLimit: (limit: number) => void;
}

const SEARCH_DEBOUNCE_MS = 300;

export type AttemptsStatusFilter = '' | NonNullable<AttemptsListFilters['status']>;
export type AttemptsSortField = Extract<
  NonNullable<AttemptsListFilters['sortBy']>,
  'startedAt' | 'attemptNumber' | 'studentName'
>;
type AttemptsSortOrder = NonNullable<AttemptsListFilters['sortOrder']>;

function useAttemptFilters(setAttemptsPage: AnalyticsAttemptsOptions['setAttemptsPage']) {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AttemptsStatusFilter>('');
  const [sortBy, setSortBy] = useState<AttemptsSortField>('startedAt');
  const [sortOrder, setSortOrder] = useState<AttemptsSortOrder>('desc');

  // Запрос уходит после паузы в наборе, а не на каждую букву. Страница сбрасывается вместе с
  // поиском: иначе на 3-й странице нового, более короткого списка было бы пусто.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const resetPage = () => setAttemptsPage(() => 1);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    resetPage();
  };
  const handleStatusChange = (value: AttemptsStatusFilter) => {
    setStatus(value);
    resetPage();
  };
  const handleSortChange = (field: AttemptsSortField) => {
    if (field === sortBy) {
      setSortOrder((previous) => (previous === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'studentName' ? 'asc' : 'desc');
    }
    resetPage();
  };

  const filters = { search: search || undefined, status: status || undefined, sortBy, sortOrder };
  return {
    filters,
    searchInput,
    status,
    onSearchChange: handleSearchChange,
    onStatusChange: handleStatusChange,
    onSortChange: handleSortChange,
  };
}

function useAttemptsExport(
  effectivePublicLinkId: number | null,
  shortCode: string | undefined,
  filters: AttemptsListFilters,
) {
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Файл строится по тем же поиску, статусу и сортировке, что и таблица, но без постраничности.
  const handleExport = async () => {
    if (!effectivePublicLinkId) {
      return;
    }

    setIsExporting(true);
    setExportError(null);

    try {
      const blob = await testsAdminAttemptsControllerExportPublicLinkAttempts(
        effectivePublicLinkId,
        {
          ...filters,
          timeZone: getBrowserTimeZone(),
        },
      );

      downloadTestAnalyticsBlob(
        blob,
        `attempts-${shortCode ?? effectivePublicLinkId}-${new Date()
          .toISOString()
          .slice(0, 10)}.xlsx`,
      );
    } catch {
      setExportError('Не удалось сформировать файл. Попробуйте еще раз.');
    } finally {
      setIsExporting(false);
    }
  };

  return { isExporting, exportError, handleExport };
}

export function useAnalyticsAttempts({
  selectedPublicLink,
  effectivePublicLinkId,
  effectiveTopicId,
  attemptsPage,
  attemptsLimit,
  setAttemptsPage,
  setAttemptsLimit,
}: AnalyticsAttemptsOptions) {
  const { filters, onSortChange, ...controls } = useAttemptFilters(setAttemptsPage);
  const { isExporting, exportError, handleExport } = useAttemptsExport(
    effectivePublicLinkId,
    selectedPublicLink?.shortCode,
    filters,
  );
  const {
    failedAnalysisCount,
    publicAttempts,
    publicAttemptsPage,
    publicAttemptsQuery,
    publicAttemptsTotal,
    publicAttemptsTotalPages,
  } = usePaginatedPublicAttempts(effectivePublicLinkId, attemptsPage, attemptsLimit, filters);
  const { restartAttemptAnalysis, isRestartingAttempt, restartFailedAnalyses, isRestartingFailed } =
    useRestartAnalysis(effectivePublicLinkId);
  const [isRestartConfirmOpen, setIsRestartConfirmOpen] = useState(false);
  const {
    detailView,
    detailAttempt,
    attemptDetailQuery,
    isDetailDialogOpen,
    handleOpenAttemptDetails,
    handleCloseAttemptDetails,
  } = useAttemptDetail();
  const [pendingDeleteAttemptId, setPendingDeleteAttemptId] = useState<number | null>(null);
  const { deleteAttempt, isDeleting } = useDeletePublicLinkAttempt(
    effectivePublicLinkId,
    effectiveTopicId,
  );

  const handleConfirmDeleteAttempt = () => {
    if (pendingDeleteAttemptId === null) {
      return;
    }

    deleteAttempt(pendingDeleteAttemptId, () => {
      setPendingDeleteAttemptId(null);
      handleCloseAttemptDetails();
    });
  };

  return {
    table: {
      selectedPublicLink,
      publicAttempts,
      isLoading: publicAttemptsQuery.isLoading,
      isFetching: publicAttemptsQuery.isFetching,
      page: publicAttemptsPage,
      pageSize: attemptsLimit,
      total: publicAttemptsTotal,
      totalPages: publicAttemptsTotalPages,
      onPageSizeChange: setAttemptsLimit,
      onPreviousPage: () => setAttemptsPage((page) => Math.max(1, page - 1)),
      onNextPage: () => setAttemptsPage((page) => Math.min(publicAttemptsTotalPages, page + 1)),
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
      onSortChange,
      hasActiveFilters: Boolean(filters.search || filters.status),
      exportError,
      onOpenAttemptDetails: handleOpenAttemptDetails,
    },
    toolbar: {
      ...controls,
      isExporting,
      onExport: handleExport,
      failedAnalysisCount,
      isRestartingFailed,
      onRequestRestart: () => setIsRestartConfirmOpen(true),
    },
    detail: {
      isOpen: isDetailDialogOpen,
      detailView,
      detailAttempt: detailAttempt ?? null,
      isLoading: attemptDetailQuery.isLoading,
      isRestartingAnalysis: isRestartingAttempt,
      onClose: handleCloseAttemptDetails,
      onRestartAnalysis: restartAttemptAnalysis,
      onRequestDelete: setPendingDeleteAttemptId,
    },
    deletion: {
      open: pendingDeleteAttemptId !== null,
      isConfirming: isDeleting,
      onConfirm: handleConfirmDeleteAttempt,
      onClose: () => setPendingDeleteAttemptId(null),
    },
    restart: {
      open: isRestartConfirmOpen,
      onConfirm: () => {
        setIsRestartConfirmOpen(false);
        restartFailedAnalyses();
      },
      onClose: () => setIsRestartConfirmOpen(false),
    },
  };
}
