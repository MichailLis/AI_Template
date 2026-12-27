import { useMemo, useState } from 'react';

import {
  useTestsAdminAttemptsControllerGetAttemptDetail,
  useTestsAdminAttemptsControllerListPublicLinkAttempts,
} from '@/shared/api/generated/tests/tests';

import { ATTEMPTS_LIMIT } from './use-admin-public-links-stats-workspace.model';

import type { AttemptDetailView } from './use-admin-public-links-stats-workspace.model';
import type { TestsAdminAttemptsControllerListPublicLinkAttemptsParams } from '@/shared/api/model';

/** Пока ИИ-анализ идёт (в том числе после перезапуска), таблица и карточка сами догружают итог. */
const PENDING_ANALYSIS_POLL_MS = 5000;
const PENDING_RESULT_KINDS: ReadonlySet<string> = new Set(['PENDING', 'ALGORITHM_AI_PENDING']);

export type AttemptsListFilters = Pick<
  TestsAdminAttemptsControllerListPublicLinkAttemptsParams,
  'search' | 'status' | 'sortBy' | 'sortOrder'
>;

export const usePaginatedPublicAttempts = (
  effectivePublicLinkId: number | null,
  attemptsPage: number,
  attemptsLimit: number = ATTEMPTS_LIMIT,
  filters: AttemptsListFilters = {},
) => {
  const publicAttemptsQuery = useTestsAdminAttemptsControllerListPublicLinkAttempts(
    effectivePublicLinkId ?? 0,
    { page: attemptsPage, limit: attemptsLimit, ...filters },
    {
      query: {
        enabled: Boolean(effectivePublicLinkId),
        refetchInterval: (query) =>
          query.state.data?.attempts.some((attempt) =>
            PENDING_RESULT_KINDS.has(attempt.analysisResultKind),
          )
            ? PENDING_ANALYSIS_POLL_MS
            : false,
      },
    },
  );
  const publicAttempts = useMemo(
    () => publicAttemptsQuery.data?.attempts ?? [],
    [publicAttemptsQuery.data?.attempts],
  );

  return {
    failedAnalysisCount: publicAttemptsQuery.data?.failedAnalysisCount ?? 0,
    publicAttempts,
    publicAttemptsPage: publicAttemptsQuery.data?.page ?? attemptsPage,
    publicAttemptsQuery,
    publicAttemptsTotal: publicAttemptsQuery.data?.total ?? 0,
    publicAttemptsTotalPages: publicAttemptsQuery.data?.totalPages ?? 1,
  };
};

export const useAttemptDetail = () => {
  const [selection, setSelection] = useState<{ attemptId: number; view: AttemptDetailView } | null>(
    null,
  );
  const detailAttemptId = selection?.attemptId;
  const attemptDetailQuery = useTestsAdminAttemptsControllerGetAttemptDetail(detailAttemptId ?? 0, {
    query: {
      enabled: Boolean(detailAttemptId),
      refetchInterval: (query) =>
        PENDING_RESULT_KINDS.has(query.state.data?.analysis?.resultKind ?? '')
          ? PENDING_ANALYSIS_POLL_MS
          : false,
    },
  });

  return {
    detailView: selection?.view ?? null,
    detailAttempt: attemptDetailQuery.data,
    attemptDetailQuery,
    isDetailDialogOpen: selection !== null,
    handleOpenAttemptDetails: (attemptId: number, view: AttemptDetailView) =>
      setSelection({ attemptId, view }),
    handleCloseAttemptDetails: () => setSelection(null),
  };
};
