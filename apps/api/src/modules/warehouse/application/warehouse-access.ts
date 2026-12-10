import { WarehouseNotFoundError, WarehouseForbiddenError } from './errors/application.errors';
import { type WarehouseMemberRepository } from './ports/repositories/warehouse-member.repository';
import { WarehouseRole } from '../domain/enums/warehouse-role';
export class WarehouseAccess {
  constructor(private readonly members: WarehouseMemberRepository) {}
  async requireMember(
    warehouseId: string,
    userId: string,
    missing: Error = new WarehouseNotFoundError({ warehouseId }),
  ) {
    const member = await this.members.find(warehouseId, userId);
    if (!member) throw missing;
    return member;
  }
  async requireOwner(warehouseId: string, userId: string, missing?: Error) {
    const member = await this.requireMember(warehouseId, userId, missing);
    if (member.role !== WarehouseRole.OWNER) throw new WarehouseForbiddenError();
  }
}
