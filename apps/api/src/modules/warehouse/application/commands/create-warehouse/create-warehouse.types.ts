export interface CreateWarehouseInput {
  actorUserId: string;
  name: string;
}

export interface CreateWarehouseResult {
  warehouseId: string;
  name: string;
  mapId: string;
  version: number;
}
