import type {
  Accepted,
  AccessDto,
  ChangeInput,
  InvitationInput,
  StaffDto,
  StaffMember,
  TokenDto,
  WorkspaceDto,
  WorkspaceList,
} from '@/shared/api/saas-client';

export type Access = AccessDto;
export type Permission = Access['permissions'][number];
export type Member = StaffMember;
export type Team = StaffDto;
export type Workspace = WorkspaceDto;
export type Change = ChangeInput;

export interface WorkspaceApi {
  checked<T>(promise: Promise<T>): Promise<T>;
  list(signal: AbortSignal): Promise<WorkspaceList>;
  staff(slug: string, signal: AbortSignal): Promise<Team>;
  change(slug: string, input: Change): Promise<void>;
  invite(slug: string, input: InvitationInput): Promise<TokenDto>;
  accept(token: string): Promise<Accepted>;
  logout(): Promise<void>;
}
