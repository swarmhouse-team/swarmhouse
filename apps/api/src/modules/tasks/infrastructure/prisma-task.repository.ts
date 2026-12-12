import type { ListTasksQuery, Task } from '@robots/shared';
import type { PrismaTransaction } from '../../../common/infrastructure/prisma-transaction';
import type { TaskRecord } from '../../../generated/prisma/client';
import type { NewTask, TaskRepository } from '../application/ports/repositories/task.repository';

function present({ idempotencyKey: _key, createdAt, ...fields }: TaskRecord): Task {
  return { ...fields, createdAt: createdAt.toISOString() };
}

export class PrismaTaskRepository implements TaskRepository {
  constructor(private readonly tx: PrismaTransaction) {}
  async findByKey(warehouseId: string, createdBy: string, idempotencyKey: string) {
    const row = await this.tx.db.taskRecord.findUnique({
      where: { warehouseId_createdBy_idempotencyKey: { warehouseId, createdBy, idempotencyKey } },
    });
    return row ? present(row) : null;
  }
  async insertIfAbsent(input: NewTask) {
    const [row] = await this.tx.db.taskRecord.createManyAndReturn({
      data: [input],
      skipDuplicates: true,
    });
    return row ? present(row) : null;
  }
  async delete(warehouseId: string, id: string) {
    const result = await this.tx.db.taskRecord.deleteMany({ where: { warehouseId, id } });
    return result.count === 1;
  }
  async list(warehouseId: string, { limit, offset }: ListTasksQuery) {
    // One statement gives the count and page the same READ COMMITTED snapshot, even past the last page.
    const rows = await this.tx.db.$queryRaw<
      Array<Omit<TaskRecord, 'idempotencyKey'> & { total: bigint }>
    >`
 SELECT counts.total, p.id, p.warehouse_id AS "warehouseId",
 p.from_station_id AS "fromStationId", p.to_station_id AS "toStationId",
 p.from_station_name AS "fromStationName", p.to_station_name AS "toStationName",
 p.created_by AS "createdBy", p.created_at AS "createdAt"
 FROM (SELECT count(*) AS total FROM tasks WHERE warehouse_id = ${warehouseId}::uuid) counts
 LEFT JOIN (SELECT * FROM tasks WHERE warehouse_id = ${warehouseId}::uuid
 ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}) p ON true
 ORDER BY p.created_at DESC, p.id DESC`;
    return {
      total: Number(rows[0]?.total ?? 0),
      items: rows.flatMap(({ total: _total, createdAt, ...task }) =>
        task.id === null ? [] : [{ ...task, createdAt: createdAt.toISOString() }],
      ),
    };
  }
}
