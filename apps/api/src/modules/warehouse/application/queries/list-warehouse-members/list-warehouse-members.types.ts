import type { StoredWarehouseInvitation } from '../../ports/repositories/warehouse-invitation.repository';
import type { StoredWarehouseMember } from '../../ports/repositories/warehouse-member.repository';

export interface ListWarehouseMembersInput {
  actorUserId: string;
  warehouseId: string;
}

export interface ListWarehouseMembersResult {
  members: StoredWarehouseMember[];
  invitations: StoredWarehouseInvitation[];
}
