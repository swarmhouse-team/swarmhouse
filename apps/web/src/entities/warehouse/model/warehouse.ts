import type { WarehouseDetails, WarehouseListItem } from '@robots/shared';

export type WarehouseRole = WarehouseListItem['myRole'];
export type SimulationStatus = 'running' | 'paused' | 'not_started';
export type WarehouseMapSize = { width: number; height: number };
export type WarehouseMemberRole = WarehouseRole;
export type WarehouseMemberStatus = 'active' | 'pending';

export type WarehouseMember = {
  id: string;
  name: string;
  email: string;
  role: WarehouseMemberRole;
  status: WarehouseMemberStatus;
  isCurrentUser: boolean;
};

export type Warehouse = WarehouseDetails & {
  role: WarehouseRole;
  mapSize?: WarehouseMapSize;
  robotsCount?: number;
  stationsCount?: number;
  simulationStatus?: SimulationStatus;
  members?: readonly WarehouseMember[];
};

export function toWarehouse({ myRole, ...details }: WarehouseListItem): Warehouse {
  return { ...details, role: myRole };
}
