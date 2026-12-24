import { ActorUserId } from '../../../../common/auth/actor-user-id.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type {
  ChangeWarehouseMemberRoleResponse,
  InviteWarehouseMemberResponse,
  ListWarehouseInvitationsResponse,
  ListWarehouseMembersResponse,
} from '@robots/shared';

import { ChangeWarehouseMemberRole } from '../../application/commands/change-warehouse-member-role/change-warehouse-member-role.use-case';
import { InviteWarehouseMember } from '../../application/commands/invite-warehouse-member/invite-warehouse-member.use-case';
import { RemoveWarehouseMember } from '../../application/commands/remove-warehouse-member/remove-warehouse-member.use-case';
import { RevokeWarehouseInvitation } from '../../application/commands/revoke-warehouse-invitation/revoke-warehouse-invitation.use-case';
import { ListWarehouseMembers } from '../../application/queries/list-warehouse-members/list-warehouse-members.use-case';
import {
  ChangeWarehouseMemberRoleDto,
  InviteWarehouseMemberDto,
  WarehouseInvitationPathParamsDto,
  WarehouseMemberPathParamsDto,
  WarehousePathParamsDto,
} from './warehouse-http.dto';
import {
  toWarehouseInvitationBody,
  toWarehouseMemberBody,
  toWarehouseRole,
} from './warehouse-member.body';

@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'A valid access JWT is required' })
@ApiTags('warehouse-members')
@Controller('warehouses')
export class WarehouseMembersController {
  constructor(
    private readonly listWarehouseMembers: ListWarehouseMembers,
    private readonly inviteWarehouseMember: InviteWarehouseMember,
    private readonly revokeWarehouseInvitation: RevokeWarehouseInvitation,
    private readonly changeWarehouseMemberRole: ChangeWarehouseMemberRole,
    private readonly removeWarehouseMember: RemoveWarehouseMember,
  ) {}

  @Get(':warehouseId/members')
  @ApiOperation({ summary: 'List active members and pending invitations' })
  @ApiOkResponse({ description: 'Active members and pending invitations in one response' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiNotFoundResponse({ description: 'Warehouse was not found for this user' })
  async listMembers(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<ListWarehouseMembersResponse> {
    const result = await this.listWarehouseMembers.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
    return {
      members: result.members.map(toWarehouseMemberBody),
      invitations: result.invitations.map(toWarehouseInvitationBody),
    };
  }

  @Get(':warehouseId/invitations')
  @ApiOperation({ summary: 'List pending invitations' })
  @ApiOkResponse({ description: 'Pending invitations' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiNotFoundResponse({ description: 'Warehouse was not found for this user' })
  async listInvitations(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<ListWarehouseInvitationsResponse> {
    const result = await this.listWarehouseMembers.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
    return { invitations: result.invitations.map(toWarehouseInvitationBody) };
  }

  @Post(':warehouseId/invitations')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Invite an email to the warehouse' })
  @ApiCreatedResponse({ description: 'The invitation is pending; no membership was created' })
  @ApiBadRequestResponse({ description: 'Invalid path or body' })
  @ApiForbiddenResponse({ description: 'Owner role required' })
  @ApiNotFoundResponse({ description: 'Warehouse was not found for this user' })
  @ApiConflictResponse({
    description: 'MEMBER_ALREADY_EXISTS or INVITATION_ALREADY_EXISTS for this email',
  })
  async invite(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
    @Body() body: InviteWarehouseMemberDto,
  ): Promise<InviteWarehouseMemberResponse> {
    const invitation = await this.inviteWarehouseMember.execute({
      actorUserId,
      warehouseId: params.warehouseId,
      email: body.email,
      role: toWarehouseRole(body.role),
    });
    return toWarehouseInvitationBody(invitation);
  }

  @Delete(':warehouseId/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  @ApiNoContentResponse({ description: 'The invitation was revoked; there is no body' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiForbiddenResponse({ description: 'Owner role required' })
  @ApiNotFoundResponse({ description: 'Invitation was not found in this warehouse' })
  async revokeInvitation(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehouseInvitationPathParamsDto,
  ): Promise<void> {
    await this.revokeWarehouseInvitation.execute({
      actorUserId,
      warehouseId: params.warehouseId,
      invitationId: params.invitationId,
    });
  }

  @Patch(':warehouseId/members/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change the role of another active member' })
  @ApiOkResponse({ description: 'The member with the new role' })
  @ApiBadRequestResponse({ description: 'Invalid path or body' })
  @ApiForbiddenResponse({ description: 'Owner role required' })
  @ApiNotFoundResponse({ description: 'Member was not found in this warehouse' })
  @ApiUnprocessableEntityResponse({ description: 'CANNOT_MODIFY_SELF' })
  @ApiConflictResponse({ description: 'LAST_OWNER' })
  async changeRole(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehouseMemberPathParamsDto,
    @Body() body: ChangeWarehouseMemberRoleDto,
  ): Promise<ChangeWarehouseMemberRoleResponse> {
    const member = await this.changeWarehouseMemberRole.execute({
      actorUserId,
      warehouseId: params.warehouseId,
      userId: params.userId,
      role: toWarehouseRole(body.role),
    });
    return toWarehouseMemberBody(member);
  }

  @Delete(':warehouseId/members/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove another active member from the warehouse' })
  @ApiNoContentResponse({ description: 'The membership was removed; there is no body' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiForbiddenResponse({ description: 'Owner role required' })
  @ApiNotFoundResponse({ description: 'Member was not found in this warehouse' })
  @ApiUnprocessableEntityResponse({ description: 'CANNOT_MODIFY_SELF' })
  @ApiConflictResponse({ description: 'LAST_OWNER' })
  async removeMember(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehouseMemberPathParamsDto,
  ): Promise<void> {
    await this.removeWarehouseMember.execute({
      actorUserId,
      warehouseId: params.warehouseId,
      userId: params.userId,
    });
  }
}
