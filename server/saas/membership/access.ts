import type { Access, Action, Member, Resource } from './types';

type Permission = Access['permissions'][number];

export function allows(
  member: Access & { role: Member['role'] },
  action: Action,
  resource: Resource,
): boolean {
  const admin = member.role === 'ADMIN';
  const permitted = (permission: Permission) => admin || member.permissions.includes(permission);
  const assignedTopic =
    resource.topicId !== undefined && (admin || member.topics.includes(resource.topicId));
  const assignedLink =
    resource.linkId !== undefined && (admin || member.links.includes(resource.linkId));

  switch (action) {
    case 'CREATE_TESTS':
      return permitted('CREATE_TESTS');
    case 'EDIT_TESTS':
    case 'PUBLISH_TESTS':
      return assignedTopic && permitted(action);
    case 'MANAGE_LINKS':
      return assignedTopic && (resource.linkId === undefined || assignedLink) && permitted(action);
    case 'VIEW_SUMMARIES':
    case 'VIEW_RESULTS':
      return assignedLink && permitted(action);
    case 'EXPORT_SUMMARY':
      return assignedLink && permitted('EXPORT_REPORTS') && permitted('VIEW_SUMMARIES');
    case 'EXPORT_RESULTS':
      return assignedLink && permitted('EXPORT_REPORTS') && permitted('VIEW_RESULTS');
    case 'RETRY_ANALYSIS':
      return assignedLink && permitted('RETRY_ANALYSIS') && permitted('VIEW_RESULTS');
    default:
      return false;
  }
}

const methodologist: Permission[] = [
  'CREATE_TESTS',
  'EDIT_TESTS',
  'PUBLISH_TESTS',
  'MANAGE_LINKS',
  'VIEW_SUMMARIES',
];

export const presets = {
  methodologist,
  teacher: [...methodologist, 'VIEW_RESULTS'],
  observer: ['VIEW_SUMMARIES'],
} satisfies Record<string, Permission[]>;
