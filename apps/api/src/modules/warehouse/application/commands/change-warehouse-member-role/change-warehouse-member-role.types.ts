import type { WarehouseRole } from '../../../domain/enums/warehouse-role';

export interface ChangeWarehouseMemberRoleInput {
  actorUserId: string;
  warehouseId: string;
  userId: string;
  role: WarehouseRole;
}
