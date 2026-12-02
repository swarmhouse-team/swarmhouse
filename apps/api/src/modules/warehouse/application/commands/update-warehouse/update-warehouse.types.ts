export interface UpdateWarehouseInput {
  actorUserId: string;
  warehouseId: string;
  name: string;
}

export interface UpdateWarehouseResult {
  warehouseId: string;
  name: string;
}
