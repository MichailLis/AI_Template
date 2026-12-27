import { RotateCw } from 'lucide-react';

import { PublicTestStudentAnalysisView } from '@/entities/public-test';
import { getAttemptStatusLabel } from '@/shared/lib/attempt-status-labels';
import { getQuestionTypeLabel } from '@/shared/lib/report-value-labels';
import { adminClassNames, adminToneClassNames } from '@/shared/ui/admin-design-tokens';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

import { getAttemptDescriptionName, getAttemptProfileText } from '../lib/attempt-profile';

import type { AttemptProfile } from '../lib/attempt-profile';
import type { AttemptDetailView } from '../model/use-admin-public-links-stats-workspace.model';

interface AttemptAnswer {
  questionId: number;
  questionType: string;
  questionTitle: string;
  answerPayload: unknown;
  updatedAt: string;
}

interface AttemptAnalysis {
  status: string;
  providerMode: string;
  resultKind: string;
  generatedAt: string | null;
  summary: unknown;
  rawText: string | null;
  errorMessage: string | null;
  /** ИИ-часть упала и её можно перезапустить; у профориентации сама запись при этом READY. */
  canRestart: boolean;
}

interface AttemptDetail extends AttemptProfile {
  attemptId: number;
  startedAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  professionAtlasUrl: string | null;
  attemptNumber: number;
  status: string;
  analysis: AttemptAnalysis | null;
  answers: AttemptAnswer[];
}

const getAttemptTimingItems = (
  attempt: AttemptDetail,
  formatDateTime: (value: string | null) => string,
) => [
  { label: 'ID попытки', value: String(attempt.attemptId) },
  { label: 'Начало работы', value: formatDateTime(attempt.startedAt) },
  { label: 'Завершение работы', value: formatDateTime(attempt.finishedAt) },
  { label: 'Истекает через', value: formatDateTime(attempt.expiresAt) },
];

/** Упавший ИИ-анализ: причина и кнопка. Сервер сам отказывается перезапускать то, что не упало. */
function RestartAnalysisNotice({
  analysis,
  attemptId,
  isRestarting,
  onRestart,
}: {
  analysis: AttemptAnalysis | null;
  attemptId: number;
  isRestarting: boolean;
  onRestart: (attemptId: number) => void;
}) {
  if (!analysis?.canRestart) {
    return null;
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 ${adminClassNames.panel.warningInline}`}
    >
      <span>
        ИИ-анализ не удался{analysis.errorMessage ? `: ${analysis.errorMessage}` : ''}. Если причина
        устранена (ключ, баланс, сервис провайдера), запустите его заново.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={isRestarting}
        onClick={() => onRestart(attemptId)}
      >
        <RotateCw className="h-4 w-4" />
        {isRestarting ? 'Перезапускаем...' : 'Перезапустить анализ'}
      </Button>
    </div>
  );
}

interface PublicLinksAttemptDetailDialogProps {
  isOpen: boolean;
  detailView: AttemptDetailView | null;
  detailAttempt: AttemptDetail | null;
  isLoading: boolean;
  isRestartingAnalysis: boolean;
  onClose: () => void;
  onRestartAnalysis: (attemptId: number) => void;
  formatDateTime: (value: string | null) => string;
  toPrettyJson: (value: unknown) => string;
  /** Удаление начинает родитель: он же показывает подтверждение. */
  onRequestDelete?: (attemptId: number) => void;
}

function AttemptAnswers({
  answers,
  formatDateTime,
  toPrettyJson,
}: Pick<PublicLinksAttemptDetailDialogProps, 'formatDateTime' | 'toPrettyJson'> & {
  answers: AttemptAnswer[];
}) {
  return (
    <div className="space-y-3">
      {answers.length === 0 ? (
        <p className={`text-sm ${adminClassNames.text.muted}`}>Ответы не найдены.</p>
      ) : (
        answers.map((answer) => (
          <div
            key={`${answer.questionId}-${answer.updatedAt}`}
            className={adminClassNames.panel.compactCard}
          >
            <p className={`text-sm font-medium ${adminClassNames.text.heading}`}>
              {answer.questionTitle}
            </p>
            <p className={`mt-1 text-xs ${adminClassNames.text.muted}`}>
              #{answer.questionId} • {getQuestionTypeLabel(answer.questionType)} • изменён{' '}
              {formatDateTime(answer.updatedAt)}
            </p>
            {/* Сырой ответ нужен только при разборе проблемы, поэтому он свернут. */}
            <details className="mt-2">
              <summary className={`cursor-pointer text-xs ${adminClassNames.text.muted}`}>
                Технические данные ответа
              </summary>
              <pre className={`mt-2 ${adminClassNames.code.block}`}>
                {toPrettyJson(answer.answerPayload)}
              </pre>
            </details>
          </div>
        ))
      )}
    </div>
  );
}

function AttemptContent({
  detailView,
  detailAttempt,
  isLoading,
  isRestartingAnalysis,
  onRestartAnalysis,
  formatDateTime,
  toPrettyJson,
  onRequestDelete,
}: Omit<PublicLinksAttemptDetailDialogProps, 'isOpen' | 'onClose'>) {
  if (isLoading) {
    return <p className={`text-sm ${adminClassNames.text.muted}`}>Загрузка...</p>;
  }

  if (!detailAttempt) {
    return (
      <p className={`text-sm ${adminToneClassNames.danger.textAccent}`}>
        Не удалось получить детали прохождения.
      </p>
    );
  }

  return (
    <>
      <div className={adminClassNames.panel.compactCard}>
        <p className={`text-sm font-medium ${adminClassNames.text.heading}`}>Профиль участника</p>
        <p className={`mt-1 text-sm ${adminClassNames.text.muted}`}>
          {getAttemptProfileText(detailAttempt) || '—'}
        </p>
        <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
          {getAttemptTimingItems(detailAttempt, formatDateTime).map((item) => (
            <div key={item.label}>
              <dt className={adminClassNames.text.kicker}>{item.label}</dt>
              <dd className={`text-sm ${adminClassNames.text.heading}`}>{item.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {detailView === 'analysis' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{getAttemptStatusLabel(detailAttempt.status)}</Badge>
          </div>

          {detailAttempt.status === 'IN_PROGRESS' && !detailAttempt.analysis ? (
            <p className={`text-sm ${adminClassNames.text.muted}`}>
              Прохождение не завершено: анализ появится после ответа на все вопросы.
            </p>
          ) : (
            <>
              <RestartAnalysisNotice
                analysis={detailAttempt.analysis}
                attemptId={detailAttempt.attemptId}
                isRestarting={isRestartingAnalysis}
                onRestart={onRestartAnalysis}
              />
              <PublicTestStudentAnalysisView
                analysis={detailAttempt.analysis}
                professionAtlasUrl={detailAttempt.professionAtlasUrl}
                generatedAtLabel={`Сгенерировано: ${formatDateTime(
                  detailAttempt.analysis?.generatedAt ?? null,
                )}`}
              />
            </>
          )}
        </div>
      ) : null}

      {detailView === 'answers' ? (
        <AttemptAnswers
          answers={detailAttempt.answers}
          formatDateTime={formatDateTime}
          toPrettyJson={toPrettyJson}
        />
      ) : null}

      {onRequestDelete ? (
        <div className="mt-6 flex justify-end border-t border-admin-border pt-4">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => onRequestDelete(detailAttempt.attemptId)}
          >
            Удалить попытку
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function PublicLinksAttemptDetailDialog({
  isOpen,
  onClose,
  ...content
}: PublicLinksAttemptDetailDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={`left-4 right-4 top-4 max-h-[calc(100vh-2rem)] w-auto max-w-none translate-x-0 translate-y-0 overflow-hidden p-0 sm:left-[50%] sm:right-auto sm:w-[calc(100vw-2rem)] sm:max-w-4xl sm:translate-x-[-50%] ${adminClassNames.dialog.content}`}
      >
        <div className="max-h-[calc(100vh-2rem)] overflow-y-auto p-6 pr-10">
          <DialogHeader>
            <DialogTitle>
              {content.detailView === 'analysis' ? 'Анализ студента' : 'Ответы студента'}
            </DialogTitle>
            <DialogDescription>
              {content.detailAttempt
                ? `${getAttemptDescriptionName(content.detailAttempt)} • прохождение #${
                    content.detailAttempt.attemptNumber
                  }`
                : 'Загружаем данные прохождения...'}
            </DialogDescription>
          </DialogHeader>

          <AttemptContent {...content} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
