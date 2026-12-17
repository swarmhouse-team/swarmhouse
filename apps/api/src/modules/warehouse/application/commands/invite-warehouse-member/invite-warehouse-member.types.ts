import type { WarehouseRole } from '../../../domain/enums/warehouse-role';

export interface InviteWarehouseMemberInput {
  actorUserId: string;
  warehouseId: string;
  email: string;
  role: WarehouseRole;
}
