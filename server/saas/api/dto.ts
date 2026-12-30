import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Permission } from '../.prisma/client/enums';

export class LoginInput {
  @ApiProperty() email!: string;
  @ApiProperty() password!: string;
}
export class Accepted {
  @ApiProperty() slug!: string;
}
export class TokenDto {
  @ApiProperty() token!: string;
}
export class ResultDto {
  @ApiProperty() success!: boolean;
}
export class WorkspaceDto extends Accepted {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['ADMIN', 'STAFF'] }) role!: 'ADMIN' | 'STAFF';
}
export class WorkspaceList {
  @ApiProperty() userId!: number;
  @ApiProperty({ type: [WorkspaceDto] }) workspaces!: WorkspaceDto[];
}
export class PlatformWorkspace extends Accepted {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() status!: string;
}
export class AccessDto {
  @ApiProperty({ enum: Permission, isArray: true }) permissions!: Permission[];
  @ApiProperty({ type: [Number] }) topics!: number[];
  @ApiProperty({ type: [Number] }) links!: number[];
}
export class StaffMember extends AccessDto {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: ['ADMIN', 'STAFF'] }) role!: 'ADMIN' | 'STAFF';
}
export class TopicOption {
  @ApiProperty() id!: number;
  @ApiProperty() title!: string;
}
export class LinkOption extends TopicOption {
  @ApiProperty() topicId!: number;
}
export class StaffDto {
  @ApiProperty() selfId!: number;
  @ApiProperty() userId!: number;
  @ApiProperty({ type: [StaffMember] }) members!: StaffMember[];
  @ApiProperty({ type: [TopicOption] }) topics!: TopicOption[];
  @ApiProperty({ type: [LinkOption] }) links!: LinkOption[];
}
export class InitialInput {
  @ApiProperty() email!: string;
}
export class InvitationInput extends InitialInput {
  @ApiProperty() access!: AccessDto;
}
export class ChangeInput {
  @ApiProperty() membershipId!: number;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: ['edit', 'promote', 'demote', 'revoke', 'leave'] }) action!: string;
  @ApiPropertyOptional() access?: AccessDto;
}
export class PublicEntry {
  @ApiProperty() title!: string;
}
export class PublicAttempt extends PublicEntry {
  @ApiProperty() status!: string;
  @ApiProperty() versionNumber!: number;
}
