import { WarehouseRole } from '../../../src/modules/warehouse/domain/enums/warehouse-role';
import { PrismaWarehouseMemberRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse-member.repository';
import { WarehouseAccess } from '../../../src/modules/warehouse/application/warehouse-access';
import { RecordingCache } from '../../../src/common/testing/recording-cache';
import { GetWarehouse } from '../../../src/modules/warehouse/application/queries/get-warehouse/get-warehouse.use-case';
import { ListWarehouses } from '../../../src/modules/warehouse/application/queries/list-warehouses/list-warehouses.use-case';
import { PrismaTransaction } from '../../../src/common/infrastructure/prisma-transaction';
import { createRecordingLogger } from '../../../src/common/testing/create-recording-logger';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const RECORDED_AT = new Date('2026-01-01T00:00:00.000Z');

import { CachePort } from '../../../src/cache/application/ports/cache.port';
import { CreateWarehouse } from '../../../src/modules/warehouse/application/commands/create-warehouse/create-warehouse.use-case';
import { DeleteWarehouse } from '../../../src/modules/warehouse/application/commands/delete-warehouse/delete-warehouse.use-case';
import { EditWarehouseMap } from '../../../src/modules/warehouse/application/commands/edit-warehouse-map/edit-warehouse-map.use-case';
import type { IdGenerator } from '../../../src/common/application/id-generator';
import type { LoggerPort } from '../../../src/common/application/logger.port';
import type { WarehouseNotifier } from '../../../src/modules/warehouse/application/ports/system/warehouse-notifier';
import { WarehouseMap } from '../../../src/modules/warehouse/domain/entities/warehouse-map';
import { Warehouse } from '../../../src/modules/warehouse/domain/entities/warehouse';
import { Position } from '../../../src/common/domain/position';
import { PrismaWarehouseMapRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse-map.repository';
import { SystemClock } from '../../../src/common/infrastructure/system-clock';
import { PrismaWarehouseRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse.repository';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from './clean-warehouse-tables';
import { PrismaWarehouseLifecycleLock } from '../../../src/modules/warehouse/infrastructure/prisma/prisma-warehouse-lifecycle-lock';
import type { SimulationLockService } from '../../../src/modules/simulation-runtime/application/services';

const KEPT_WAREHOUSE_ID = '11111111-1111-4111-8111-11111111111a';
const NEW_WAREHOUSE_ID = '77777777-7777-4111-8111-77777777777a';
const MAP_ID = '22222222-2222-7111-8111-22222222222b';
const ROBOT_ID = '33333333-3333-4111-8111-33333333333c';

const silentLogger: LoggerPort = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

const silentNotifier: WarehouseNotifier = {
  async mapChanged() {},
  async warehouseUpdated() {},
  async warehouseDeleted() {},
};

const idleSimulationLock: Pick<SimulationLockService, 'withLock'> = {
  async withLock<T>(_warehouseId: string, operation: (token: string) => Promise<T>): Promise<T> {
    return operation('test-lock-token');
  },
};

const idleSimulationStore = {
  async get(): Promise<null> {
    return null;
  },
};

function fixedIds(ids: readonly string[]): IdGenerator {
  let index = 0;
  return {
    next() {
      const id = ids[index];
      index += 1;
      if (id === undefined) {
        throw new Error('The id stub has no further ids');
      }
      return id;
    },
  };
}

class UnusedCache extends CachePort {
  get(): Promise<null> {
    return Promise.resolve(null);
  }

  set(): Promise<void> {
    return Promise.resolve();
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }
}

describe('warehouse use cases in PrismaTransaction', () => {
  let transaction: PrismaTransaction;
  let warehouseLock: PrismaWarehouseLifecycleLock;
  let warehouses: PrismaWarehouseRepository;
  let access: WarehouseAccess;
  let members: PrismaWarehouseMemberRepository;
  let maps: PrismaWarehouseMapRepository;

  beforeEach(async () => {
    transaction = new PrismaTransaction(getTestPrisma(), createRecordingLogger().logger);
    warehouseLock = new PrismaWarehouseLifecycleLock(transaction);
    members = new PrismaWarehouseMemberRepository(transaction);
    access = new WarehouseAccess(members);
    warehouses = new PrismaWarehouseRepository(transaction);
    maps = new PrismaWarehouseMapRepository(transaction);
    await cleanWarehouseTables();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it.each([true, false])(
    'reads its own writes without touching the shared cache (primed: %s)',
    async (primed) => {
      const cache = new RecordingCache();
      const get = new GetWarehouse(access, transaction, warehouses, cache);
      const list = new ListWarehouses(warehouses);
      const warehouse = Warehouse.create(KEPT_WAREHOUSE_ID, 'Original');
      const input = { actorUserId: 'owner', warehouseId: warehouse.id };
      await warehouses.insert(warehouse, RECORDED_AT);
      await members.insert({
        warehouseId: KEPT_WAREHOUSE_ID,
        userId: 'owner',
        role: WarehouseRole.OWNER,
      });
      if (primed) {
        await get.execute(input);
        await list.execute({ actorUserId: 'owner' });
      }
      const read = vi.spyOn(cache, 'get');
      const write = vi.spyOn(cache, 'set');
      const rollback = new Error('roll back rename');
      await expect(
        transaction.run(async () => {
          await warehouses.save(warehouse.rename('Pending'), RECORDED_AT);
          expect((await get.execute(input)).name).toBe('Pending');
          expect(
            (await list.execute({ actorUserId: 'owner' })).items.map((item) => item.name),
          ).toEqual(['Pending']);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
      expect(read).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect((await get.execute(input)).name).toBe('Original');
      expect((await list.execute({ actorUserId: 'owner' })).items.map((item) => item.name)).toEqual(
        ['Original'],
      );
    },
  );

  it('composes create and edit and discards their effects on outer rollback', async () => {
    const notifier = { ...silentNotifier, mapChanged: vi.fn() };
    const create = new CreateWarehouse(
      members,
      transaction,
      warehouses,
      maps,
      fixedIds([NEW_WAREHOUSE_ID, MAP_ID]),
      new SystemClock(),
      silentLogger,
    );
    const edit = new EditWarehouseMap(
      access,
      transaction,
      maps,
      fixedIds([]),
      silentLogger,
      notifier,
      {
        async release() {
          throw new Error('Unexpected station removal');
        },
      },
    );
    const rollback = new Error('roll back both commands');

    await expect(
      transaction.run(async () => {
        const created = await create.execute({ actorUserId: 'owner', name: 'Side' });
        const edited = await edit.execute({
          actorUserId: 'owner',
          mapId: created.mapId,
          expectedVersion: created.version,
          operation: { type: 'addObstacle', position: { x: 1, y: 1 } },
        });
        expect(edited.version).toBe(1);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect(await warehouses.findById(NEW_WAREHOUSE_ID)).toBeNull();
    expect(await maps.findById(MAP_ID)).toBeNull();
    expect(notifier.mapChanged).not.toHaveBeenCalled();
  });

  it('rolls back a new warehouse when the map id is already stored', async () => {
    const kept = Warehouse.create(KEPT_WAREHOUSE_ID, 'Kept');
    const map = WarehouseMap.create(MAP_ID, KEPT_WAREHOUSE_ID);
    await warehouses.insert(kept, RECORDED_AT);
    await members.insert({
      warehouseId: KEPT_WAREHOUSE_ID,
      userId: 'owner',
      role: WarehouseRole.OWNER,
    });
    await maps.insert(map);
    const useCase = new CreateWarehouse(
      members,
      transaction,
      warehouses,
      maps,
      fixedIds([NEW_WAREHOUSE_ID, MAP_ID]),
      new SystemClock(),
      silentLogger,
    );

    await expect(useCase.execute({ actorUserId: 'owner', name: 'Side' })).rejects.toBeInstanceOf(
      Error,
    );

    expect(await warehouses.findById(NEW_WAREHOUSE_ID)).toBeNull();
    expect(await warehouses.findById(KEPT_WAREHOUSE_ID)).toEqual({
      id: KEPT_WAREHOUSE_ID,
      name: 'Kept',
      createdAt: RECORDED_AT,
      updatedAt: RECORDED_AT,
    });
    expect(await maps.findById(MAP_ID)).toEqual({ snapshot: map.snapshot(), version: 0 });
  });

  it('rolls back the warehouse and map if the owner FK fails', async () => {
    const create = new CreateWarehouse(
      members,
      transaction,
      warehouses,
      maps,
      fixedIds([NEW_WAREHOUSE_ID, MAP_ID]),
      new SystemClock(),
      silentLogger,
    );
    await expect(
      create.execute({ name: 'Dock', actorUserId: 'missing-user' }),
    ).rejects.toMatchObject({ code: 'P2003' });
    expect(await warehouses.findById(NEW_WAREHOUSE_ID)).toBeNull();
    expect(await maps.findById(MAP_ID)).toBeNull();
    expect(await getTestPrisma().warehouseMember.count()).toBe(0);
  });

  it('restores a deleted map when the callback throws, then deletes through the use case', async () => {
    await warehouses.insert(Warehouse.create(KEPT_WAREHOUSE_ID, 'Kept'), RECORDED_AT);
    await members.insert({
      warehouseId: KEPT_WAREHOUSE_ID,
      userId: 'owner',
      role: WarehouseRole.OWNER,
    });
    const map = WarehouseMap.create(MAP_ID, KEPT_WAREHOUSE_ID);
    await maps.insert(map);
    await members.insert({
      warehouseId: KEPT_WAREHOUSE_ID,
      userId: 'observer',
      role: WarehouseRole.OBSERVER,
    });
    const failure = new Error('stop delete');

    await expect(
      transaction.run(async () => {
        await new DeleteWarehouse(
          access,
          transaction,
          warehouses,
          maps,
          new UnusedCache(),
          silentLogger,
          silentNotifier,
          idleSimulationLock,
          warehouseLock,
          idleSimulationStore,
        ).execute({ actorUserId: 'owner', warehouseId: KEPT_WAREHOUSE_ID });
        expect(await getTestPrisma().warehouseMember.count()).toBe(2);
        expect(await transaction.db.warehouseMember.count()).toBe(0);
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await getTestPrisma().warehouseMember.count()).toBe(2);
    expect(await maps.findById(MAP_ID)).toEqual({ snapshot: map.snapshot(), version: 0 });
    expect(await warehouses.findById(KEPT_WAREHOUSE_ID)).toEqual({
      id: KEPT_WAREHOUSE_ID,
      name: 'Kept',
      createdAt: RECORDED_AT,
      updatedAt: RECORDED_AT,
    });

    await new DeleteWarehouse(
      access,
      transaction,
      warehouses,
      maps,
      new UnusedCache(),
      silentLogger,
      silentNotifier,
      idleSimulationLock,
      warehouseLock,
      idleSimulationStore,
    ).execute({ actorUserId: 'owner', warehouseId: KEPT_WAREHOUSE_ID });

    expect(await warehouses.findById(KEPT_WAREHOUSE_ID)).toBeNull();
    expect(await maps.findByWarehouseId(KEPT_WAREHOUSE_ID)).toBeNull();
    expect(await getTestPrisma().warehouseMember.count()).toBe(0);
  });

  it('deletes a warehouse that has no map', async () => {
    await warehouses.insert(Warehouse.create(KEPT_WAREHOUSE_ID, 'Kept'), RECORDED_AT);
    await members.insert({
      warehouseId: KEPT_WAREHOUSE_ID,
      userId: 'owner',
      role: WarehouseRole.OWNER,
    });

    await new DeleteWarehouse(
      access,
      transaction,
      warehouses,
      maps,
      new UnusedCache(),
      silentLogger,
      silentNotifier,
      idleSimulationLock,
      warehouseLock,
      idleSimulationStore,
    ).execute({ actorUserId: 'owner', warehouseId: KEPT_WAREHOUSE_ID });

    expect(await warehouses.findById(KEPT_WAREHOUSE_ID)).toBeNull();
  });

  it('does not change the stored map when a robot moves onto its current cell', async () => {
    await warehouses.insert(Warehouse.create(KEPT_WAREHOUSE_ID, 'Kept'), RECORDED_AT);
    await members.insert({
      warehouseId: KEPT_WAREHOUSE_ID,
      userId: 'owner',
      role: WarehouseRole.OWNER,
    });
    const map = WarehouseMap.create(MAP_ID, KEPT_WAREHOUSE_ID);
    map.placeRobot(ROBOT_ID, 'Robot', Position.create(2, 2));
    await maps.insert(map);
    const useCase = new EditWarehouseMap(
      access,
      transaction,
      maps,
      fixedIds([]),
      silentLogger,
      silentNotifier,
      {
        async release() {
          throw new Error('Unexpected station removal');
        },
      },
    );

    const result = await useCase.execute({
      actorUserId: 'owner',
      mapId: MAP_ID,
      expectedVersion: 0,
      operation: { type: 'moveRobot', robotId: ROBOT_ID, position: { x: 2, y: 2 } },
    });

    expect(result.changed).toBe(false);
    expect(result.version).toBe(0);
    expect(await maps.findById(MAP_ID)).toEqual({ snapshot: map.snapshot(), version: 0 });
  });
});
