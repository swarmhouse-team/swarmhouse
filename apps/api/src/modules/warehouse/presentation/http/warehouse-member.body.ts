import type { WarehouseInvitation, WarehouseMember, WarehouseMemberRole } from '@robots/shared';

import type { StoredWarehouseInvitation } from '../../application/ports/repositories/warehouse-invitation.repository';
import type { StoredWarehouseMember } from '../../application/ports/repositories/warehouse-member.repository';
import { WarehouseRole } from '../../domain/enums/warehouse-role';

const publicRole = {
  [WarehouseRole.OWNER]: 'owner',
  [WarehouseRole.OBSERVER]: 'observer',
} satisfies Record<WarehouseRole, WarehouseMemberRole>;

const domainRole = {
  owner: WarehouseRole.OWNER,
  observer: WarehouseRole.OBSERVER,
} satisfies Record<WarehouseMemberRole, WarehouseRole>;

export function toWarehouseRole(role: WarehouseMemberRole): WarehouseRole {
  return domainRole[role];
}

export function toWarehouseMemberBody(member: StoredWarehouseMember): WarehouseMember {
  return {
    userId: member.userId,
    name: member.name,
    email: member.email,
    role: publicRole[member.role],
  };
}

export function toWarehouseInvitationBody(
  invitation: StoredWarehouseInvitation,
): WarehouseInvitation {
  return {
    invitationId: invitation.id,
    email: invitation.email,
    role: publicRole[invitation.role],
    status: 'pending',
  };
}
