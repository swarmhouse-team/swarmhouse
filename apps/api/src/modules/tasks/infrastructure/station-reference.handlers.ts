import { createHash } from 'node:crypto';
import {
  CommandHandler,
  QueryHandler,
  type ICommandHandler,
  type IQueryHandler,
} from '@nestjs/cqrs';
import { WAREHOUSE_REALTIME_EVENTS } from '@robots/shared';
import { PrismaTransaction } from '../../../common/infrastructure/prisma-transaction';
import {
  CountStationReferencesQuery,
  ReleaseStationReferencesCommand,
} from '../../warehouse/public';
import { WarehouseRoomPublisher } from '../../warehouse-realtime/warehouse-room.publisher';

@QueryHandler(CountStationReferencesQuery)
export class CountStationReferencesHandler implements IQueryHandler<CountStationReferencesQuery> {
  constructor(private readonly tx: PrismaTransaction) {}
  async execute({ warehouseId, stationId }: CountStationReferencesQuery) {
    if (!this.tx.isActive) throw new Error('Station references require an active transaction');
    // The map lock excludes inserts. Lock matching rows in stable order against manual deletes.
    const rows = await this.tx.db.$queryRaw<{ id: string }[]>`
 SELECT id FROM tasks WHERE warehouse_id = ${warehouseId}::uuid
 AND (from_station_id = ${stationId}::uuid OR to_station_id = ${stationId}::uuid)
 ORDER BY id FOR UPDATE`;
    const hash = createHash('sha256');
    for (const row of rows) hash.update(row.id);
    return { count: rows.length, digest: hash.digest('hex') };
  }
}

@CommandHandler(ReleaseStationReferencesCommand)
export class ReleaseStationReferencesHandler implements ICommandHandler<ReleaseStationReferencesCommand> {
  constructor(
    private readonly tx: PrismaTransaction,
    private readonly publisher: WarehouseRoomPublisher,
  ) {}
  async execute({ warehouseId, stationId }: ReleaseStationReferencesCommand) {
    if (!this.tx.isActive) throw new Error('Station release requires an active transaction');
    const rows = await this.tx.db.$queryRaw<{ id: string }[]>`
 DELETE FROM tasks WHERE warehouse_id = ${warehouseId}::uuid
 AND (from_station_id = ${stationId}::uuid OR to_station_id = ${stationId}::uuid)
 RETURNING id`;
    for (const { id: taskId } of rows) {
      this.tx.afterCommit('tasks.realtime.publish_failed', () =>
        this.publisher.publish(warehouseId, WAREHOUSE_REALTIME_EVENTS.taskDeleted, {
          warehouseId,
          taskId,
        }),
      );
    }
    return rows.map((row) => row.id);
  }
}
