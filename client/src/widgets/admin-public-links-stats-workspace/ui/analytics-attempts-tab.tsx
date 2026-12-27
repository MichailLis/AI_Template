import { FileSpreadsheet, RotateCw } from 'lucide-react';

import { formatDateTimeOrDash, formatDateTimePreciseOrDash } from '@/shared/lib/date-format';
import { AdminSelectField } from '@/shared/ui/admin-select-field';
import { Button } from '@/shared/ui/button';
import { ConfirmActionDialog } from '@/shared/ui/confirm-action-dialog';
import { Input } from '@/shared/ui/input';

import { useAnalyticsAttempts } from '../model/use-analytics-attempts';

import { PublicLinksAttemptDetailDialog } from './public-links-attempt-detail-dialog';
import { PublicLinksAttemptsTableCard } from './public-links-attempts-table-card';

import type {
  AnalyticsAttemptsOptions,
  AttemptsStatusFilter,
} from '../model/use-analytics-attempts';

const toPrettyJson = (value: unknown) => {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

function AttemptsToolbar({
  searchInput,
  onSearchChange,
  status,
  onStatusChange,
  failedAnalysisCount,
  isRestartingFailed,
  onRequestRestart,
  isExporting,
  onExport,
}: ReturnType<typeof useAnalyticsAttempts>['toolbar']) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input
        type="search"
        value={searchInput}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder="Поиск: имя, учебное заведение, группа, город"
        aria-label="Поиск по прохождениям"
        maxLength={100}
        className="sm:max-w-sm"
      />
      <AdminSelectField
        value={status}
        onChange={(event) => onStatusChange(event.target.value as AttemptsStatusFilter)}
        aria-label="Статус прохождения"
        className="sm:w-52"
      >
        <option value="">Все статусы</option>
        <option value="COMPLETED">Пройдено</option>
        <option value="IN_PROGRESS">В процессе</option>
        <option value="EXPIRED">Истекло</option>
      </AdminSelectField>
      <div className="flex flex-col gap-2 sm:ml-auto sm:flex-row">
        {failedAnalysisCount > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="sm:h-9"
            disabled={isRestartingFailed}
            onClick={onRequestRestart}
          >
            <RotateCw />
            {`Перезапустить неудачные (${failedAnalysisCount})`}
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="sm:h-9"
          disabled={isExporting}
          onClick={() => void onExport()}
        >
          <FileSpreadsheet />
          {isExporting ? 'Готовим XLSX...' : 'Выгрузить XLSX'}
        </Button>
      </div>
    </div>
  );
}

export function AnalyticsAttemptsTab(options: AnalyticsAttemptsOptions) {
  const { table, toolbar, detail, deletion, restart } = useAnalyticsAttempts(options);
  return (
    <>
      <PublicLinksAttemptsTableCard
        {...table}
        toolbar={<AttemptsToolbar {...toolbar} />}
        formatDateTime={formatDateTimeOrDash}
      />
      <PublicLinksAttemptDetailDialog
        {...detail}
        formatDateTime={formatDateTimePreciseOrDash}
        toPrettyJson={toPrettyJson}
      />
      <ConfirmActionDialog
        {...deletion}
        title="Удалить попытку?"
        description="Действие необратимо: ответы и результат ученика будут удалены. Запись об удалении останется в журнале ссылки."
        confirmLabel="Удалить попытку"
        variant="destructive"
      />
      <ConfirmActionDialog
        {...restart}
        title={`Перезапустить неудачные анализы (${toolbar.failedAnalysisCount})?`}
        description="Анализы, которые закончились ошибкой, будут запущены заново. Каждый перезапуск — отдельный платный запрос к провайдеру ИИ, поэтому сначала убедитесь, что причина устранена: ключ действует, на балансе есть средства, сервис отвечает (это показывает «Проверить ключ и баланс» в настройках). Если неудачных много, они перезапускаются партиями: повторите действие, когда партия обработается."
        confirmLabel="Перезапустить"
      />
    </>
  );
}
