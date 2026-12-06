import { TaskRepository } from '../../../src/modules/tasks/application/task.repository';
import { randomUUID } from 'node:crypto';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CachePort } from '../../../src/cache/application/ports/cache.port';
import { MemoryCache } from '../../../src/cache/infrastructure/memory/memory-cache';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { TasksModule } from '../../../src/modules/tasks/tasks.module';
import { CreateTask } from '../../../src/modules/tasks/application/create-task';
import { DeleteTask } from '../../../src/modules/tasks/application/delete-task';
import { ListTasks } from '../../../src/modules/tasks/application/list-tasks';
import { WarehouseMap } from '../../../src/modules/warehouse/domain/entities/warehouse-map';
import { toMapContent } from '../../../src/modules/warehouse/infrastructure/prisma/mapping/map-content.schema';
import { Position } from '../../../src/common/domain/position';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from '../warehouse/clean-warehouse-tables';

const warehouseId = randomUUID(),
  other = randomUUID(),
  fromStationId = randomUUID(),
  toStationId = randomUUID();
const input = {
  warehouseId,
  actorUserId: 'owner',
  fromStationId,
  toStationId,
  idempotencyKey: 'key',
};
const page = { warehouseId, actorUserId: 'observer', limit: 1, offset: 0 };

describe('Task use cases', () => {
  let app: TestingModule;
  let create: CreateTask, remove: DeleteTask, list: ListTasks;
  beforeAll(async () => {
    app = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_ACCESS_SECRET: 'fixture-secret', JWT_ACCESS_TTL: '5m' })],
        }),
        CqrsModule.forRoot(),
        TasksModule,
      ],
    })
      .overrideProvider(CachePort)
      .useValue(new MemoryCache({ maxEntries: 100 }))
      .overrideProvider(PrismaService)
      .useValue(getTestPrisma())
      .compile();
    await app.init();
    create = app.get(CreateTask);
    remove = app.get(DeleteTask);
    list = app.get(ListTasks);
  });
  afterAll(async () => {
    await app?.close();
    await disconnectTestPrisma();
  });
  beforeEach(async () => {
    await cleanWarehouseTables();
    for (const id of [warehouseId, other]) {
      const map = WarehouseMap.create(randomUUID(), id);
      map.placeStation(fromStationId, 'Source', Position.create(1, 1));
      map.placeStation(toStationId, 'Target', Position.create(2, 2));
      await getTestPrisma().warehouseRecord.create({
        data: {
          id,
          name: id,
          members: {
            create: [
              { userId: 'owner', role: 'OWNER' },
              { userId: 'observer', role: 'OBSERVER' },
            ],
          },
          map: { create: { id: map.snapshot().id, content: toMapContent(map.snapshot()) } },
        },
      });
    }
  });
  it('returns one new task and one replay for simultaneous requests', async ({
    onTestFinished,
  }) => {
    const repo = app.get(TaskRepository);
    const insert = repo.insertIfAbsent.bind(repo);
    let arrived = 0;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi.spyOn(repo, 'insertIfAbsent').mockImplementation(async (data) => {
      if (++arrived === 2) release();
      await ready;
      return insert(data);
    });
    onTestFinished(() => {
      spy.mockRestore();
    });
    const results = await Promise.all([create.execute(input), create.execute(input)]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    const task = results[0]!.task;
    expect(results[1]!.task).toEqual(task);
    expect(task).toMatchObject({
      fromStationName: 'Source',
      toStationName: 'Target',
      createdBy: 'owner',
    });
    expect(task).not.toHaveProperty('idempotencyKey');
    expect(await list.execute(page)).toEqual({ items: [task], total: 1 });
    expect(await create.execute({ ...input, fromStationId: fromStationId.toUpperCase() })).toEqual({
      created: false,
      task,
    });
    await expect(
      create.execute({ ...input, fromStationId: toStationId, toStationId: fromStationId }),
    ).rejects.toMatchObject({ clientStatus: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });
  });
  it('checks permissions before replay, deletion and listing', async () => {
    const { task } = await create.execute(input);
    await expect(create.execute({ ...input, actorUserId: 'observer' })).rejects.toMatchObject({
      clientStatus: 403,
    });
    await expect(remove.execute({ ...page, taskId: task.id })).rejects.toMatchObject({
      clientStatus: 403,
    });
    await expect(list.execute({ ...page, actorUserId: 'visitor' })).rejects.toMatchObject({
      clientStatus: 404,
    });
    expect((await list.execute(page)).total).toBe(1);
  });
  it.each(['fromStationId', 'toStationId'])('rejects missing %s', async (field) => {
    await expect(create.execute({ ...input, [field]: randomUUID() })).rejects.toMatchObject({
      code: 'STATION_NOT_FOUND',
      clientStatus: 404,
    });
    expect(await list.execute(page)).toEqual({ items: [], total: 0 });
  });
  it('rejects the same station regardless of case', async () => {
    await expect(
      create.execute({ ...input, toStationId: fromStationId.toUpperCase() }),
    ).rejects.toMatchObject({ code: 'TASK_SAME_STATIONS' });
  });
  it('scopes keys and deletion to a warehouse and releases deleted keys', async () => {
    const { task } = await create.execute(input);
    expect((await create.execute({ ...input, warehouseId: other })).created).toBe(true);
    const deletion = { warehouseId, actorUserId: 'owner', taskId: task.id };
    await expect(remove.execute({ ...deletion, warehouseId: other })).rejects.toMatchObject({
      code: 'TASK_NOT_FOUND',
    });
    await remove.execute(deletion);
    await expect(remove.execute(deletion)).rejects.toMatchObject({ code: 'TASK_NOT_FOUND' });
    expect((await create.execute(input)).task.id).not.toBe(task.id);
  });
  it('orders ties by id and keeps total beyond the last page', async () => {
    const a = await create.execute(input),
      b = await create.execute({ ...input, idempotencyKey: 'second' });
    await getTestPrisma().taskRecord.updateMany({
      where: { warehouseId },
      data: { createdAt: new Date(0) },
    });
    const ids = [a.task.id, b.task.id].sort().reverse();
    for (const offset of [0, 1]) {
      const result = await list.execute({ ...page, offset });
      expect(result.total).toBe(2);
      expect(result.items.map((t) => t.id)).toEqual([ids[offset]]);
    }
    expect(await list.execute({ ...page, offset: 2 })).toEqual({ items: [], total: 2 });
  });
});
