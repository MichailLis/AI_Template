import type { MembershipRole, Permission } from '../.prisma/client/enums';

export type Access = { permissions: Permission[]; topics: number[]; links: number[] };
export type Member = Access & { id: number; revision: number; role: MembershipRole };
export type Actor = { tenantId: number; userId: number };
export type Action = Exclude<Permission, 'EXPORT_REPORTS'> | 'EXPORT_SUMMARY' | 'EXPORT_RESULTS';
export type Resource = { topicId?: number; linkId?: number };
