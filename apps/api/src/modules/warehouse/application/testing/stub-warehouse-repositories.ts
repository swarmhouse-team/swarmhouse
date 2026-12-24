import type { WarehouseMapRepository } from '../ports/repositories/warehouse-map.repository';
import type { WarehouseRepository } from '../ports/repositories/warehouse.repository';
import type { WarehouseMemberRepository } from '../ports/repositories/warehouse-member.repository';
import type { WarehouseInvitationRepository } from '../ports/repositories/warehouse-invitation.repository';
import type { WarehouseUserRepository } from '../ports/repositories/warehouse-user.repository';
function unused(name: string): () => Promise<never> {
  return () => Promise.reject(new Error(`${name} must not be used`));
}

/** Warehouse repository whose methods throw until a spec replaces them. */
export function stubWarehouses(overrides: Partial<WarehouseRepository> = {}): WarehouseRepository {
  return {
    insert: unused('insert'),
    findById: unused('findById'),
    listForUser: unused('listForUser'),
    save: unused('save'),
    delete: unused('delete'),
    ...overrides,
  };
}

export function stubMembers(
  overrides: Partial<WarehouseMemberRepository> = {},
): WarehouseMemberRepository {
  return {
    insert: unused('member insert'),
    find: unused('member find'),
    listActive: unused('listActive'),
    lockWarehouseForOwnerChange: unused('lockWarehouseForOwnerChange'),
    countOwners: unused('countOwners'),
    changeRole: unused('changeRole'),
    delete: unused('member delete'),
    ...overrides,
  };
}

export function stubInvitations(
  overrides: Partial<WarehouseInvitationRepository> = {},
): WarehouseInvitationRepository {
  return {
    insert: unused('invitation insert'),
    findByEmail: unused('findByEmail'),
    findById: unused('invitation findById'),
    listForWarehouse: unused('listForWarehouse'),
    delete: unused('invitation delete'),
    ...overrides,
  };
}

export function stubUsers(
  overrides: Partial<WarehouseUserRepository> = {},
): WarehouseUserRepository {
  return {
    existsByEmail: unused('existsByEmail'),
    ...overrides,
  };
}

/** Map repository whose methods throw until a spec replaces them. */
export function stubMaps(overrides: Partial<WarehouseMapRepository> = {}): WarehouseMapRepository {
  return {
    insert: unused('map insert'),
    warehouseIdForMap: async () => 'warehouse',
    findById: unused('map findById'),
    findMapForStationRemoval: unused('findMapForStationRemoval'),
    findMapForTaskCreation: unused('findMapForTaskCreation'),
    findByWarehouseId: unused('map findByWarehouseId'),
    save: unused('map save'),
    deleteByWarehouseId: unused('deleteByWarehouseId'),
    ...overrides,
  };
}
