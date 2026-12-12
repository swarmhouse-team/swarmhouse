import type { PrismaTransaction } from '../../../../../common/infrastructure/prisma-transaction';
import type { Prisma, WarehouseMapRecord } from '../../../../../generated/prisma/client';
import type { WarehouseMap } from '../../../domain/entities/warehouse-map';
import type {
  SaveMapResult,
  StoredWarehouseMap,
  WarehouseMapRepository,
} from '../../../application/ports/repositories/warehouse-map.repository';
import { parseMapContent, toMapContent } from '../mapping/map-content.schema';

/** Stores one map row. It does not restore the aggregate or open a transaction. */
export class PrismaWarehouseMapRepository implements WarehouseMapRepository {
  constructor(private readonly transaction: PrismaTransaction) {}

  private get lockedDb() {
    if (!this.transaction.isActive) throw new Error('Map locks require an active transaction');
    return this.transaction.db;
  }

  async insert(map: WarehouseMap): Promise<void> {
    const snapshot = map.snapshot();
    await this.transaction.db.warehouseMapRecord.create({
      data: {
        id: snapshot.id,
        warehouseId: snapshot.warehouseId,
        version: 0,
        content: toMapContent(snapshot),
      },
    });
  }

  async warehouseIdForMap(mapId: string) {
    const row = await this.transaction.db.warehouseMapRecord.findUnique({
      where: { id: mapId },
      select: { warehouseId: true },
    });
    return row?.warehouseId ?? null;
  }

  async findById(mapId: string): Promise<StoredWarehouseMap | null> {
    const row = await this.transaction.db.warehouseMapRecord.findUnique({ where: { id: mapId } });
    return row ? this.toStored(row) : null;
  }

  async findByWarehouseId(warehouseId: string): Promise<StoredWarehouseMap | null> {
    const row = await this.transaction.db.warehouseMapRecord.findUnique({
      where: { warehouseId },
    });
    return row ? this.toStored(row) : null;
  }

  async findMapForStationRemoval(mapId: string): Promise<StoredWarehouseMap | null> {
    const [row] = await this.lockedDb.$queryRaw<
      WarehouseMapRecord[]
    >`SELECT id, warehouse_id AS "warehouseId", version, content FROM warehouse_maps WHERE id = ${mapId}::uuid FOR UPDATE`;
    return row ? this.toStored(row) : null;
  }

  async findMapForTaskCreation(warehouseId: string): Promise<StoredWarehouseMap | null> {
    const [row] = await this.lockedDb.$queryRaw<
      WarehouseMapRecord[]
    >`SELECT id, warehouse_id AS "warehouseId", version, content FROM warehouse_maps WHERE warehouse_id = ${warehouseId}::uuid FOR SHARE`;
    return row ? this.toStored(row) : null;
  }

  async save(map: WarehouseMap, expectedVersion: number): Promise<SaveMapResult> {
    const snapshot = map.snapshot();
    const updated = await this.transaction.db.warehouseMapRecord.updateMany({
      where: { id: snapshot.id, version: expectedVersion },
      data: {
        content: toMapContent(snapshot),
        version: { increment: 1 },
      },
    });
    if (updated.count === 1) {
      return { status: 'saved', version: expectedVersion + 1 };
    }

    const current = await this.transaction.db.warehouseMapRecord.findUnique({
      where: { id: snapshot.id },
      select: { version: true },
    });
    if (!current) {
      return { status: 'not_found' };
    }
    return { status: 'conflict', actualVersion: current.version };
  }

  async deleteByWarehouseId(warehouseId: string): Promise<void> {
    await this.transaction.db.warehouseMapRecord.deleteMany({
      where: { warehouseId },
    });
  }

  private toStored(row: {
    id: string;
    warehouseId: string;
    version: number;
    content: Prisma.JsonValue;
  }): StoredWarehouseMap {
    return {
      snapshot: parseMapContent(row.id, row.warehouseId, row.content),
      version: row.version,
    };
  }
}
