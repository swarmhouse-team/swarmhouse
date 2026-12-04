import type { WarehouseDetails } from '@robots/shared';

export type WarehouseRole = 'owner' | 'observer';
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

export function toWarehouse(details: WarehouseDetails): Warehouse {
  // Temporary display role until the API returns myRole.
  return { ...details, role: 'owner' };
}
