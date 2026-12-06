import { WarehouseRole } from '../../domain/enums/warehouse-role';
import { WarehouseMember } from '../../domain/entities/warehouse-member';
import { type WarehouseMemberRepository } from '../ports/repositories/warehouse-member.repository';
import { WarehouseAccess } from '../warehouse-access';
export const members: WarehouseMemberRepository = {
  async find(warehouseId, userId) {
    return new WarehouseMember(warehouseId, userId, WarehouseRole.OWNER);
  },
  async insert() {},
};
export const ownerAccess = new WarehouseAccess(members);
