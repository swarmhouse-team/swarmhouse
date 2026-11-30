import { WarehouseRole } from '../enums/warehouse-role';
export class WarehouseMember {
  constructor(
    readonly warehouseId: string,
    readonly userId: string,
    readonly role: WarehouseRole,
  ) {}
}
