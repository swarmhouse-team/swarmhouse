import type { PrismaTransaction } from '../../../../../common/infrastructure/prisma-transaction';
import type { WarehouseUserRepository } from '../../../application/ports/repositories/warehouse-user.repository';

export class PrismaWarehouseUserRepository implements WarehouseUserRepository {
  constructor(private readonly transaction: PrismaTransaction) {}

  async existsByEmail(email: string): Promise<boolean> {
    const user = await this.transaction.db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    return user !== null;
  }
}
