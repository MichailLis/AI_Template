import type { WorkspaceApi } from './model/types';

export const north = { id: 17, slug: 'north', name: 'Север', role: 'ADMIN' } as const;
export const south = { id: 29, slug: 'south', name: 'Юг', role: 'STAFF' } as const;
export const admin = {
  id: 3,
  name: 'Мария',
  email: 'm@example.org',
  role: 'ADMIN' as const,
  revision: 1,
  permissions: [],
  topics: [],
  links: [],
};
export type Staff = Awaited<ReturnType<WorkspaceApi['staff']>>;
export const anna: Staff['members'][number] = {
  id: 7,
  name: 'Анна',
  email: 'a@example.org',
  role: 'STAFF',
  revision: 11,
  permissions: ['VIEW_RESULTS', 'EXPORT_REPORTS', 'RETRY_ANALYSIS'],
  topics: [],
  links: [9],
};
export const team: Staff = {
  userId: 31,
  selfId: 3,
  members: [admin, anna],
  topics: [{ id: 5, title: 'Профориентация' }],
  links: [{ id: 9, topicId: 5, title: 'ИС-21' }],
};
export const personal: Staff = {
  ...team,
  selfId: 7,
  members: [{ ...anna, name: 'Елена', links: [21] }],
  topics: [],
  links: [{ id: 21, topicId: 6, title: 'ИС-21' }],
};
