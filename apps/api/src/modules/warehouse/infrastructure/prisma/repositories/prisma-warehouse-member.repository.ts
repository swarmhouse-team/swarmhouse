import type { PrismaTransaction } from '../../../../../common/infrastructure/prisma-transaction';
import type {
  MemberMutationResult,
  StoredWarehouseMember,
  WarehouseMemberRepository,
} from '../../../application/ports/repositories/warehouse-member.repository';
import { WarehouseMember } from '../../../domain/entities/warehouse-member';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';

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

  async listActive(warehouseId: string): Promise<StoredWarehouseMember[]> {
    const rows = await this.transaction.db.warehouseMember.findMany({
      where: { warehouseId },
      select: {
        warehouseId: true,
        userId: true,
        role: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: [{ user: { name: 'asc' } }, { userId: 'asc' }],
    });
    return rows.map((row) => ({
      warehouseId: row.warehouseId,
      userId: row.userId,
      name: row.user.name,
      email: row.user.email,
      role: WarehouseRole[row.role],
    }));
  }

  async lockWarehouseForOwnerChange(warehouseId: string): Promise<void> {
    if (!this.transaction.isActive) {
      throw new Error('Owner-change locks require an active transaction');
    }
    await this.transaction.db
      .$queryRaw`SELECT id FROM warehouses WHERE id = ${warehouseId}::uuid FOR UPDATE`;
  }

  async countOwners(warehouseId: string): Promise<number> {
    return this.transaction.db.warehouseMember.count({
      where: { warehouseId, role: 'OWNER' },
    });
  }

  async changeRole(
    warehouseId: string,
    userId: string,
    role: WarehouseRole,
  ): Promise<MemberMutationResult> {
    const result = await this.transaction.db.warehouseMember.updateMany({
      where: { warehouseId, userId },
      data: { role },
    });
    return result.count === 1 ? { status: 'done' } : { status: 'not_found' };
  }

  async delete(warehouseId: string, userId: string): Promise<MemberMutationResult> {
    const result = await this.transaction.db.warehouseMember.deleteMany({
      where: { warehouseId, userId },
    });
    return result.count === 1 ? { status: 'done' } : { status: 'not_found' };
  }
}
