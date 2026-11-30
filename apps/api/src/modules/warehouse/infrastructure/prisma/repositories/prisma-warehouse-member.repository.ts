import { type PrismaTransaction } from '../../../../../common/infrastructure/prisma-transaction';
import { type WarehouseMemberRepository } from '../../../application/ports/repositories/warehouse-member.repository';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import { WarehouseMember } from '../../../domain/entities/warehouse-member';
export class PrismaWarehouseMemberRepository implements WarehouseMemberRepository {
  constructor(private readonly transaction: PrismaTransaction) {}
  async insert(member: WarehouseMember): Promise<void> {
    await this.transaction.db.warehouseMember.create({ data: member });
  }
  async find(warehouseId: string, userId: string): Promise<WarehouseMember | null> {
    const row = await this.transaction.db.warehouseMember.findUnique({
      where: { warehouseId_userId: { warehouseId, userId } },
    });
    return row && new WarehouseMember(row.warehouseId, row.userId, WarehouseRole[row.role]);
  }
}
