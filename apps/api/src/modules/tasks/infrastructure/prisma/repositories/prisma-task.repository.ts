import { lockTaskOrder } from '../task-order';
import type { ListTasksQuery } from '@robots/shared';
import type { PrismaTransaction } from '../../../../../common/infrastructure/prisma-transaction';
import type { TaskRecord } from '../../../../../generated/prisma/client';
import type { TaskRepository } from '../../../application/ports/repositories/task.repository';
import type { Task as PlannedTask } from '../../../domain/entities/task';
import { toTaskResponse, toTaskRow } from '../mapping/task.mapper';

type TaskPageRow = { total: bigint } & (Omit<TaskRecord, 'idempotencyKey'> | { id: null });

export class PrismaTaskRepository implements TaskRepository {
  constructor(private readonly tx: PrismaTransaction) {}
  async findByKey(warehouseId: string, createdBy: string, idempotencyKey: string) {
    const row = await this.tx.db.taskRecord.findUnique({
      where: { warehouseId_createdBy_idempotencyKey: { warehouseId, createdBy, idempotencyKey } },
    });
    return row ? toTaskResponse(row) : null;
  }
  async insertIfAbsent(task: PlannedTask) {
    const { warehouseId, createdBy, idempotencyKey } = task;
    await lockTaskOrder(this.tx, warehouseId);
    // Another request may have committed the same key while we waited.
    if (await this.findByKey(warehouseId, createdBy, idempotencyKey)) return null;
    const tail = await this.tx.db.taskRecord.findFirst({
      where: { warehouseId },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    const position = (tail?.position ?? -1) + 1;
    const row = await this.tx.db.taskRecord.create({ data: toTaskRow(task, position) });
    return toTaskResponse(row);
  }
  async reorder(warehouseId: string, taskIds: string[], offset?: number) {
    await lockTaskOrder(this.tx, warehouseId);
    // Offset counts rows, not position values. Preserve the occupied slots, including gaps.
    const { items, total } = await this.readQueue(
      warehouseId,
      offset ?? 0,
      offset === undefined ? null : taskIds.length,
    );
    const byId = new Map(items.map((item) => [item.id, item]));
    if (
      items.length !== taskIds.length ||
      new Set(taskIds).size !== items.length ||
      taskIds.some((id) => !byId.has(id))
    )
      return null;
    const positions = items.map((item) => item.position);
    const changed = items.some((item, index) => item.id !== taskIds[index]);
    if (changed) {
      await this.tx.db.$executeRaw`
        UPDATE tasks AS t SET position = desired.position
        FROM unnest(${taskIds}::uuid[], ${positions}::int[]) AS desired(id, position)
        WHERE t.warehouse_id = ${warehouseId}::uuid AND t.id = desired.id
          AND t.position <> desired.position`;
    }
    return {
      changed,
      total,
      items: taskIds.map((id, index) => ({ ...byId.get(id)!, position: positions[index]! })),
    };
  }
  async delete(warehouseId: string, id: string) {
    await lockTaskOrder(this.tx, warehouseId);
    const result = await this.tx.db.taskRecord.deleteMany({ where: { warehouseId, id } });
    return result.count === 1;
  }
  async list(warehouseId: string, { limit, offset }: ListTasksQuery) {
    return this.readQueue(warehouseId, offset, limit);
  }
  private async readQueue(warehouseId: string, offset: number, limit: number | null) {
    // One statement gives the count and page the same READ COMMITTED snapshot, even past the last page.
    const rows = await this.tx.db.$queryRaw<TaskPageRow[]>`
 SELECT counts.total, p.id, p.position, p.warehouse_id AS "warehouseId",
 p.from_station_id AS "fromStationId", p.to_station_id AS "toStationId",
 p.from_station_name AS "fromStationName", p.to_station_name AS "toStationName",
 p.created_by AS "createdBy", p.created_at AS "createdAt"
 FROM (SELECT count(*) AS total FROM tasks WHERE warehouse_id = ${warehouseId}::uuid) counts
 LEFT JOIN (SELECT * FROM tasks WHERE warehouse_id = ${warehouseId}::uuid
 ORDER BY position ASC LIMIT ${limit} OFFSET ${offset}) p ON true
 ORDER BY p.position ASC`;
    return {
      total: Number(rows[0]?.total ?? 0),
      items: rows.flatMap((row) => (row.id === null ? [] : [toTaskResponse(row)])),
    };
  }
}
