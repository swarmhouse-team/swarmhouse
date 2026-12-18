import type { WarehouseAccess } from '../../warehouse-access';
import type { WarehouseInvitationRepository } from '../../ports/repositories/warehouse-invitation.repository';
import type { WarehouseMemberRepository } from '../../ports/repositories/warehouse-member.repository';
import type {
  ListWarehouseMembersInput,
  ListWarehouseMembersResult,
} from './list-warehouse-members.types';

export class ListWarehouseMembers {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly members: WarehouseMemberRepository,
    private readonly invitations: WarehouseInvitationRepository,
  ) {}

  async execute(input: ListWarehouseMembersInput): Promise<ListWarehouseMembersResult> {
    await this.access.requireMember(input.warehouseId, input.actorUserId);
    const [members, invitations] = await Promise.all([
      this.members.listActive(input.warehouseId),
      this.invitations.listForWarehouse(input.warehouseId),
    ]);
    return { members, invitations };
  }
}
