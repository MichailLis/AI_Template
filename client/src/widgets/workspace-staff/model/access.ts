import type { Access, Permission, Team } from './types';

export const permissions: Record<Permission, string> = {
  CREATE_TESTS: 'Создавать тесты',
  EDIT_TESTS: 'Редактировать тесты',
  PUBLISH_TESTS: 'Публиковать тесты',
  MANAGE_LINKS: 'Управлять ссылками',
  VIEW_SUMMARIES: 'Смотреть сводки',
  VIEW_RESULTS: 'Смотреть результаты',
  EXPORT_REPORTS: 'Выгружать отчёты',
  RETRY_ANALYSIS: 'Повторять анализ',
};

const methodologist: Permission[] = [
  'CREATE_TESTS',
  'EDIT_TESTS',
  'PUBLISH_TESTS',
  'MANAGE_LINKS',
  'VIEW_SUMMARIES',
];
export const presets: Record<string, Permission[]> = {
  'Без прав': [],
  Методист: methodologist,
  Педагог: [...methodologist, 'VIEW_RESULTS'],
  Наблюдатель: ['VIEW_SUMMARIES'],
};

export function effectiveActions(access: Access, team: Team) {
  const has = (permission: Permission) => access.permissions.includes(permission);
  const topics = team.topics.some((topic) => access.topics.includes(topic.id));
  const links = team.links.filter((link) => access.links.includes(link.id));
  const summaries = links.length > 0 && has('VIEW_SUMMARIES');
  const results = links.length > 0 && has('VIEW_RESULTS');
  return [
    has('CREATE_TESTS') && 'Создание тестов',
    topics && has('EDIT_TESTS') && 'Редактирование тестов',
    topics && has('PUBLISH_TESTS') && 'Публикация тестов',
    topics && has('MANAGE_LINKS') && 'Выпуск ссылок',
    has('MANAGE_LINKS') &&
      links.some((link) => access.topics.includes(link.topicId)) &&
      'Изменение назначенных ссылок',
    summaries && 'Просмотр сводок',
    results && 'Просмотр результатов',
    summaries && has('EXPORT_REPORTS') && 'Выгрузка сводок',
    results && has('EXPORT_REPORTS') && 'Выгрузка результатов',
    results && has('RETRY_ANALYSIS') && 'Повтор анализа',
  ].filter(Boolean);
}
