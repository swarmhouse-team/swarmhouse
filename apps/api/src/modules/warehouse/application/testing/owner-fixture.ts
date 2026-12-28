import { WarehouseRole } from '../../domain/enums/warehouse-role';
import { WarehouseMember } from '../../domain/entities/warehouse-member';
import { type WarehouseMemberRepository } from '../ports/repositories/warehouse-member.repository';
import { WarehouseAccess } from '../warehouse-access';

function unused(name: string): () => Promise<never> {
  return () => Promise.reject(new Error(`${name} must not be used`));
}

export const members: WarehouseMemberRepository = {
  async find(warehouseId, userId) {
    return new WarehouseMember(warehouseId, userId, WarehouseRole.OWNER);
  },
  async insert() {},
  listActive: unused('listActive'),
  lockWarehouseForOwnerChange: unused('lockWarehouseForOwnerChange'),
  countOwners: unused('countOwners'),
  changeRole: unused('changeRole'),
  delete: unused('delete'),
};

export const ownerAccess = new WarehouseAccess(members);
