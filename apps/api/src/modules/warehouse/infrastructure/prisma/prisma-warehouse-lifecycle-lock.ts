import type { PrismaTransaction } from '../../../../common/infrastructure/prisma-transaction';

import type { WarehouseLifecycleLock } from '../../application/ports/system/warehouse-lifecycle-lock';
import { WarehouseNotFoundError } from '../../application/errors/application.errors';

export class PrismaWarehouseLifecycleLock implements WarehouseLifecycleLock {
  constructor(private readonly transaction: PrismaTransaction) {}

  async withLock<T>(warehouseId: string, operation: () => Promise<T>): Promise<T> {
    return this.transaction.run(async () => {
      const rows = await this.transaction.db.$queryRaw<{ id: string }[]>`
        SELECT "id"
        FROM "warehouses"
        WHERE "id" = ${warehouseId}::uuid
        FOR UPDATE
      `;

      if (rows.length === 0) {
        throw new WarehouseNotFoundError({ warehouseId });
      }

      return operation();
    });
  }
}
