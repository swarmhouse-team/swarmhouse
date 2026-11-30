import type { WarehouseMapSnapshot } from '../../../domain/entities/warehouse-map';

export type GetWarehouseMapInput = { actorUserId: string } & (
  { mapId: string } | { warehouseId: string }
);

export interface GetWarehouseMapResult {
  snapshot: WarehouseMapSnapshot;
  version: number;
}
