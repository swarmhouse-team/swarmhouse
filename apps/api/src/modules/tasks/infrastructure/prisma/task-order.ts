import type { PrismaTransaction } from '../../../../common/infrastructure/prisma-transaction';

// Lock after any map lock, before touching task rows. Also serializes writes to an empty queue.
export async function lockTaskOrder(tx: PrismaTransaction, warehouseId: string) {
  if (!tx.isActive) throw new Error('Task order requires an active transaction');
  await tx.db
    .$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('tasks:' || ${warehouseId}::uuid::text, 0))`;
}
