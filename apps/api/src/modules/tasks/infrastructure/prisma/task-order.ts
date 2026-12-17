import type { PrismaTransaction } from '../../../../common/infrastructure/prisma-transaction';

// Lock after any map lock, before touching task rows. Also serializes writes to an empty queue.
export async function lockTaskOrder(tx: PrismaTransaction, warehouseId: string) {
  if (!tx.isActive) throw new Error('Task order requires an active transaction');
  await tx.db
    .$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('tasks:' || ${warehouseId}::uuid::text, 0))`;
}
export async function compactTaskOrder(tx: PrismaTransaction, warehouseId: string) {
  await tx.db.$executeRaw`
 WITH ranked AS (
 SELECT id, row_number() OVER (ORDER BY position) - 1 AS pos
 FROM tasks WHERE warehouse_id = ${warehouseId}::uuid
 )
 UPDATE tasks SET position=ranked.pos FROM ranked
 WHERE tasks.id=ranked.id AND tasks.position<>ranked.pos`;
}
