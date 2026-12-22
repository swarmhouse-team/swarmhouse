import { PrismaWarehouseMapRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse-map.repository';
import { io, type Socket } from 'socket.io-client';
import { AppSocketIoAdapter } from '../../../src/common/socket/app-socket-io.adapter';
import {
  taskDeletedEventSchema,
  warehouseMapChangedEventSchema,
  SOCKET_ENGINE_PATH,
  WAREHOUSE_SOCKET_NAMESPACE,
  WAREHOUSE_REALTIME_EVENTS as events,
} from '@robots/shared';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import request from 'supertest';
import { taskSchema } from '@robots/shared';
import { httpProviders } from '../../../src/common/http/http.providers';
import { mapThrownError } from '../../../src/common/http/map-thrown-error';
import { PrismaTransaction } from '../../../src/common/infrastructure/prisma-transaction';
import { WarehouseRoomPublisher } from '../../../src/modules/warehouse-realtime/warehouse-room.publisher';
import { EditWarehouseMap } from '../../../src/modules/warehouse/application/commands/edit-warehouse-map/edit-warehouse-map.use-case';
import { stationInUseParamsSchema, apiErrorSchema } from '@robots/shared';
import { TaskRepository } from '../../../src/modules/tasks/application/ports/repositories/task.repository';
import { randomUUID } from 'node:crypto';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest';
import { CachePort } from '../../../src/cache/application/ports/cache.port';
import { MemoryCache } from '../../../src/cache/infrastructure/memory/memory-cache';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { TasksModule } from '../../../src/modules/tasks/tasks.module';
import { ReorderTasks } from '../../../src/modules/tasks/application/commands/reorder-tasks/reorder-tasks.use-case';
import { CreateTask } from '../../../src/modules/tasks/application/commands/create-task/create-task.use-case';
import { DeleteTask } from '../../../src/modules/tasks/application/commands/delete-task/delete-task.use-case';
import { ListTasks } from '../../../src/modules/tasks/application/queries/list-tasks/list-tasks.use-case';
import { WarehouseMap } from '../../../src/modules/warehouse/domain/entities/warehouse-map';
import { toMapContent } from '../../../src/modules/warehouse/infrastructure/prisma/mapping/map-content.schema';
import { Position } from '../../../src/common/domain/position';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from '../warehouse/clean-warehouse-tables';

const warehouseId = randomUUID(),
  other = randomUUID(),
  fromStationId = randomUUID(),
  toStationId = randomUUID();
const third = randomUUID();
const input = {
  warehouseId,
  actorUserId: 'owner',
  fromStationId,
  toStationId,
  idempotencyKey: 'key',
};
const page = { warehouseId, actorUserId: 'observer', limit: 1, offset: 0 };

describe('Task use cases', () => {
  let app: INestApplication;
  let publish: ReturnType<typeof vi.fn<WarehouseRoomPublisher['publish']>>;
  const mapId = randomUUID();
  const edit = (confirmationToken?: string, expectedVersion = 0) =>
    app.get(EditWarehouseMap).execute({
      actorUserId: 'owner',
      mapId,
      expectedVersion,
      operation: {
        type: 'removeStation',
        stationId: fromStationId,
        ...(confirmationToken ? { confirm: true, confirmationToken } : {}),
      },
    });
  async function warning(token?: string) {
    try {
      await edit(token);
    } catch (error) {
      const mapped = mapThrownError(error);
      expect(mapped).toMatchObject({ status: 409, body: { code: 'STATION_IN_USE' } });
      const details = apiErrorSchema.parse(mapped?.body).details;
      expect(details?.[0]).toMatchObject({ path: 'operation.stationId', code: 'STATION_IN_USE' });
      return stationInUseParamsSchema.parse(details?.[0]?.params);
    }
    throw new Error('Expected confirmation request');
  }
  let create: CreateTask, remove: DeleteTask, list: ListTasks;
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [...httpProviders],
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
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    const publisher = app.get(WarehouseRoomPublisher);
    publish = vi.fn(publisher.publish.bind(publisher));
    publisher.publish = publish;
    app.useWebSocketAdapter(new AppSocketIoAdapter(app, ['http://fixture.local']));
    await app.listen(0, '127.0.0.1');
    create = app.get(CreateTask);
    remove = app.get(DeleteTask);
    list = app.get(ListTasks);
  });
  afterAll(async () => {
    await app?.close();
    await disconnectTestPrisma();
  });
  beforeEach(async () => {
    publish.mockClear();
    await cleanWarehouseTables();
    for (const id of [warehouseId, other]) {
      const map = WarehouseMap.create(id === warehouseId ? mapId : randomUUID(), id);
      map.placeStation(third, 'Buffer', Position.create(3, 3));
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
  function synchronizeInserts() {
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
    return () => spy.mockRestore();
  }
  it('returns one new task and one replay for simultaneous requests', async () => {
    onTestFinished(synchronizeInserts());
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
  it('rolls back positions and suppresses the event when the transaction fails', async () => {
    const x = await create.execute(input);
    const y = await create.execute({ ...input, idempotencyKey: 'y' });
    publish.mockClear();
    await expect(
      app.get(PrismaTransaction).run(async () => {
        await app
          .get(ReorderTasks)
          .execute({ warehouseId, actorUserId: 'owner', taskIds: [y.task.id, x.task.id] });
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await list.execute({ ...page, limit: 10 })).toEqual({
      items: [x.task, y.task],
      total: 2,
    });
    expect(publish).not.toHaveBeenCalled();
  });
  it('orders by queue position and keeps total beyond the last page', async () => {
    const a = await create.execute(input),
      b = await create.execute({ ...input, idempotencyKey: 'second' });
    await getTestPrisma().taskRecord.updateMany({
      where: { warehouseId },
      data: { createdAt: new Date(0) },
    });
    const ids = [a.task.id, b.task.id];
    for (const offset of [0, 1]) {
      const result = await list.execute({ ...page, offset });
      expect(result.total).toBe(2);
      expect(result.items.map((t) => t.id)).toEqual([ids[offset]]);
    }
    expect(await list.execute({ ...page, offset: 2 })).toEqual({ items: [], total: 2 });
  });

  it('requires confirmation and deletes only linked tasks before the map event', async () => {
    const a = await create.execute(input);
    const b = await create.execute({
      ...input,
      idempotencyKey: 'reverse',
      fromStationId: toStationId,
      toStationId: fromStationId,
    });
    const keep = await create.execute({ ...input, idempotencyKey: 'keep', fromStationId: third });
    publish.mockClear();
    const params = await warning();
    expect(params).toMatchObject({ stationId: fromStationId, count: 2 });
    expect((await list.execute(page)).total).toBe(3);
    expect(publish).not.toHaveBeenCalled();
    await app.get(PrismaTransaction).run(async () => {
      const result = await edit(params.confirmationToken);
      expect(result.snapshot.stations.some((s) => s.id === fromStationId)).toBe(false);
      expect(publish).not.toHaveBeenCalled();
    });
    expect(await list.execute(page)).toEqual({ items: [keep.task], total: 1 });
    expect(publish.mock.calls.map((c) => c[1])).toEqual([
      'task.deleted',
      'task.deleted',
      'warehouse.map.changed',
    ]);
    expect(
      publish.mock.calls
        .slice(0, 2)
        .map((c) => taskDeletedEventSchema.parse(c[2]).taskId)
        .sort(),
    ).toEqual([a.task.id, b.task.id].sort());
    expect(warehouseMapChangedEventSchema.parse(publish.mock.calls[2]?.[2]).operation).toEqual({
      type: 'removeStation',
      stationId: fromStationId,
    });
    await expect(create.execute(input)).rejects.toMatchObject({ code: 'STATION_NOT_FOUND' });
  });
  it('removes an unreferenced station without confirmation or task events', async () => {
    const result = await edit();
    expect(result.version).toBe(1);
    expect(result.snapshot.stations.map((s) => s.id)).not.toContain(fromStationId);
    expect(publish.mock.calls.map((c) => c[1])).toEqual([events.mapChanged]);
    await expect(create.execute(input)).rejects.toMatchObject({ code: 'STATION_NOT_FOUND' });
  });
  it('restores released tasks when map persistence fails', async () => {
    const { task } = await create.execute(input);
    const { confirmationToken } = await warning();
    publish.mockClear();
    const tx = app.get(PrismaTransaction);
    const failure = new Error('simulated map write failure');
    const save = vi
      .spyOn(app.get(PrismaWarehouseMapRepository), 'save')
      .mockImplementationOnce(async () => {
        expect(await tx.db.taskRecord.count({ where: { warehouseId } })).toBe(0);
        throw failure;
      });
    onTestFinished(() => {
      save.mockRestore();
    });
    await expect(edit(confirmationToken)).rejects.toBe(failure);
    expect(await list.execute(page)).toEqual({ items: [task], total: 1 });
    expect((await warning()).confirmationToken).toBe(confirmationToken);
    expect(publish).not.toHaveBeenCalled();
  });
  it('checks the map version before releasing references and rolls back aborted edits', async () => {
    await create.execute(input);
    publish.mockClear();
    const { confirmationToken } = await warning();
    await expect(edit(confirmationToken, 1)).rejects.toMatchObject({
      code: 'MAP_VERSION_CONFLICT',
    });
    await expect(
      app.get(PrismaTransaction).run(async () => {
        await edit(confirmationToken);
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect((await list.execute(page)).total).toBe(1);
    expect((await warning()).confirmationToken).toBe(confirmationToken);
    expect(publish).not.toHaveBeenCalled();
  });
  it('invalidates confirmation when a task is replaced at the same count', async () => {
    const { task } = await create.execute(input);
    const first = await warning();
    await remove.execute({ ...input, taskId: task.id });
    await create.execute(input);
    const second = await warning(first.confirmationToken);
    expect(second.count).toBe(first.count);
    expect(second.confirmationToken).not.toBe(first.confirmationToken);
    expect((await list.execute(page)).total).toBe(1);
  });

  it('serializes manual deletion against confirmed removal', async () => {
    const { task } = await create.execute(input);
    const { confirmationToken } = await warning();
    const tx = app.get(PrismaTransaction);
    let competing: Promise<unknown> | undefined;
    await tx.run(async () => {
      await edit(confirmationToken);
      const [backend] = await tx.db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      competing = getTestPrisma()
        .taskRecord.deleteMany({ where: { id: task.id } })
        .then((result) => result.count);
      await vi.waitFor(
        async () => {
          const rows = await getTestPrisma().$queryRaw<
            { pid: number }[]
          >`SELECT pid FROM pg_stat_activity WHERE ${backend!.pid}::int = ANY(pg_blocking_pids(pid))`;
          expect(rows.length).toBeGreaterThan(0);
        },
        { timeout: 2500 },
      );
    });
    await expect(competing).resolves.toBe(0);
  });
  it.each(['create', 'remove'])(
    'serializes concurrent operations when %s locks first',
    async (first) => {
      const tx = app.get(PrismaTransaction);
      let unlock!: () => void, locked!: (pid: number) => void;
      const ready = new Promise<number>((resolve) => {
        locked = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      const holder = tx.run(async () => {
        const [backend] = await tx.db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        if (first === 'create') await create.execute(input);
        else await edit();
        locked(backend!.pid);
        await gate;
      });
      const pid = await ready;
      const competing =
        first === 'create'
          ? warning()
          : expect(create.execute(input)).rejects.toMatchObject({ code: 'STATION_NOT_FOUND' });
      try {
        await vi.waitFor(
          async () => {
            const rows = await getTestPrisma().$queryRaw<
              { pid: number }[]
            >`SELECT pid FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
            expect(rows.length).toBeGreaterThan(0);
          },
          { timeout: 2500 },
        );
      } finally {
        unlock();
        await holder;
      }
      await competing;
      if (first === 'create') await edit((await warning()).confirmationToken);
      expect((await list.execute(page)).total).toBe(0);
      await expect(create.execute(input)).rejects.toMatchObject({ code: 'STATION_NOT_FOUND' });
    },
  );

  it('queues direct task changes only on commit and suppresses replay and rollback', async () => {
    const tx = app.get(PrismaTransaction);
    await expect(
      tx.run(async () => {
        await create.execute(input);
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(publish).not.toHaveBeenCalled();
    const { task } = await tx.run(async () => {
      const result = await create.execute(input);
      expect(publish).not.toHaveBeenCalled();
      return result;
    });
    await create.execute(input);
    expect(publish.mock.calls).toEqual([[warehouseId, events.taskCreated, task]]);
    const deletion = { warehouseId, actorUserId: 'owner', taskId: task.id };
    await expect(
      tx.run(async () => {
        await remove.execute(deletion);
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    await tx.run(async () => {
      await remove.execute(deletion);
      expect(publish).toHaveBeenCalledTimes(1);
    });
    expect(publish.mock.calls[1]).toEqual([
      warehouseId,
      events.taskDeleted,
      { warehouseId, taskId: task.id },
    ]);
  });

  it('delivers exactly one event per change to the subscribed warehouse only', async () => {
    const url = (await app.getUrl()) + WAREHOUSE_SOCKET_NAMESPACE;
    const token = app
      .get(JwtService)
      .sign({ sub: 'observer', email: 'observer@fixture.invalid' }, { expiresIn: 60 });
    const sockets: Socket[] = [];
    async function subscribe(id: string) {
      const socket = io(url, {
        path: SOCKET_ENGINE_PATH,
        auth: { token },
        forceNew: true,
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { Origin: 'http://fixture.local' },
      });
      sockets.push(socket);
      const received: unknown[] = [];
      socket.onAny((event, payload) => received.push([event, payload]));
      expect(await socket.timeout(3000).emitWithAck(events.subscribe, { warehouseId: id })).toEqual(
        { ok: true },
      );
      return received;
    }
    try {
      const first = await subscribe(warehouseId);
      const second = await subscribe(other);
      const { task } = await create.execute(input);
      await create.execute(input);
      await remove.execute({ warehouseId, actorUserId: 'owner', taskId: task.id });
      const otherResult = await create.execute({ ...input, warehouseId: other });
      // Acknowledgements follow earlier events on each ordered Socket.IO connection.
      for (const socket of sockets)
        await socket.timeout(3000).emitWithAck(events.unsubscribe, {
          warehouseId: socket === sockets[0] ? warehouseId : other,
        });
      expect(first).toEqual([
        [events.taskCreated, task],
        [events.taskDeleted, { warehouseId, taskId: task.id }],
      ]);
      expect(second).toEqual([[events.taskCreated, otherResult.task]]);
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  describe('HTTP', () => {
    const url = '/api/warehouses/' + warehouseId + '/tasks';
    const body = { fromStationId, toStationId, idempotencyKey: 'http' };
    function auth(sub = 'owner') {
      return (
        'Bearer ' +
        app.get(JwtService).sign({ sub, email: sub + '@fixture.invalid' }, { expiresIn: 300 })
      );
    }
    it('checks membership after an in-flight append commits', async () => {
      const { task } = await create.execute(input);
      const tx = app.get(PrismaTransaction);
      let pending: Promise<number> | undefined;
      await tx.run(async () => {
        await create.execute({ ...input, idempotencyKey: 'another' });
        const [holder] = await tx.db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        pending = request(app.getHttpServer())
          .put(url + '/order')
          .set('Authorization', auth())
          .send({ taskIds: [task.id] })
          .then((r) => r.status);
        await vi.waitFor(
          async () => {
            const blocked = await getTestPrisma().$queryRaw<
              { pid: number }[]
            >`SELECT pid FROM pg_stat_activity WHERE ${holder!.pid}::int=ANY(pg_blocking_pids(pid))`;
            expect(blocked.length).toBeGreaterThan(0);
          },
          { timeout: 2500 },
        );
      });
      await expect(pending).resolves.toBe(409);
    });
    it('persists queue order, appends, preserves gaps and publishes only actual changes', async () => {
      const client = request(app.getHttpServer());
      const put = (taskIds: string[]) =>
        client
          .put(url + '/order')
          .set('Authorization', auth())
          .send({ taskIds });
      await put([]).expect(200, { items: [], total: 0 });
      const { task: x } = await create.execute(input);
      const { task: y } = await create.execute({ ...input, idempotencyKey: 'y' });
      publish.mockClear();
      const ids = [y.id, x.id];
      const expected = {
        items: [
          { ...y, position: 0 },
          { ...x, position: 1 },
        ],
        total: 2,
      };
      await put(ids).expect(200, expected);
      await put(ids).expect(200, expected);
      expect(publish.mock.calls).toEqual([
        [warehouseId, events.taskReordered, { warehouseId, taskIds: ids, positions: [0, 1] }],
      ]);
      await client.get(url).set('Authorization', auth('observer')).expect(200, expected);
      const { task: z } = await create.execute({ ...input, idempotencyKey: 'z' });
      expect(z.position).toBe(2);
      await client
        .delete(url + '/' + x.id)
        .set('Authorization', auth())
        .expect(204);
      expect(await list.execute({ ...page, offset: 1 })).toEqual({
        items: [z],
        total: 2,
      });
    });
    it('swaps two tasks on the first 100-row page without sending the 101st', async () => {
      const rows = Array.from({ length: 101 }, (_, position) => ({
        id: randomUUID(),
        warehouseId,
        position,
        fromStationId,
        toStationId,
        fromStationName: 'Source',
        toStationName: 'Target',
        createdBy: 'owner',
        idempotencyKey: 'page-' + position,
      }));
      await getTestPrisma().taskRecord.createMany({ data: rows });
      const client = request(app.getHttpServer());
      const ids = rows.slice(0, 100).map((row) => row.id);

      [ids[0], ids[99]] = [ids[99]!, ids[0]!];

      const response = await client
        .put(url + '/order')
        .set('Authorization', auth())
        .send({ taskIds: ids, offset: 0 })
        .expect(200);
      expect(response.body.total).toBe(101);
      expect(response.body.items.map((item: { id: string }) => item.id)).toEqual(ids);
      expect((await list.execute({ ...page, offset: 100 })).items[0]).toMatchObject({
        id: rows[100]!.id,
        position: 100,
      });
    });
    it('reorders only a loaded page, even after deletions leave position gaps', async () => {
      const client = request(app.getHttpServer());
      const tasks = [];
      for (let n = 0; n < 5; n++)
        tasks.push((await create.execute({ ...input, idempotencyKey: 'task-' + n })).task);
      const [x, y, z, w, v] = tasks;
      await client
        .delete(url + '/' + z!.id)
        .set('Authorization', auth())
        .expect(204);
      const tail = await create.execute({ ...input, idempotencyKey: 'tail' });
      expect(tail.task.position).toBe(5);
      publish.mockClear();
      const put = (offset: number, taskIds: string[]) =>
        client
          .put(url + '/order')
          .set('Authorization', auth())
          .send({ taskIds, offset });
      const taskIds = [w!.id, y!.id];
      await put(0, taskIds).expect(409);
      await put(1, taskIds).expect(200, {
        items: [
          { ...w, position: 1 },
          { ...y, position: 3 },
        ],
        total: 5,
      });
      expect(publish.mock.calls).toEqual([
        [warehouseId, events.taskReordered, { warehouseId, offset: 1, taskIds, positions: [1, 3] }],
      ]);
      await put(0, [w!.id, x!.id]).expect(200);
      expect((await list.execute({ ...page, limit: 10 })).items).toEqual([
        { ...w, position: 0 },
        { ...x, position: 1 },
        { ...y, position: 3 },
        v,
        tail.task,
      ]);
    });
    it('rejects unauthorized, duplicate, stale and foreign orders without changing tasks', async () => {
      const client = request(app.getHttpServer());
      const put = (taskIds: string[], role = 'owner') =>
        client
          .put(url + '/order')
          .set('Authorization', auth(role))
          .send({ taskIds });
      const { task: x } = await create.execute(input);
      const { task: y } = await create.execute({ ...input, idempotencyKey: 'y' });
      const { task: foreign } = await create.execute({ ...input, warehouseId: other });
      publish.mockClear();
      await client
        .put(url + '/order')
        .send({ taskIds: [] })
        .expect(401);
      await put([y.id, x.id], 'observer').expect(403);
      await put([x.id, x.id]).expect(400);
      await put([x.id]).expect(409);
      await put([foreign.id, x.id])
        .expect(409)
        .expect((r) => {
          expect(r.body.code).toBe('TASK_ORDER_CONFLICT');
        });
      expect(await list.execute({ ...page, limit: 10 })).toEqual({ items: [x, y], total: 2 });
      expect(publish).not.toHaveBeenCalled();
    });
    it('cascades warehouse deletion without affecting an identical key in another warehouse', async () => {
      const client = request(app.getHttpServer());
      const owner = auth();
      await client.post(url).set('Authorization', owner).send(body).expect(201);
      const otherUrl = '/api/warehouses/' + other + '/tasks';
      const saved = await client.post(otherUrl).set('Authorization', owner).send(body).expect(201);
      const task = taskSchema.parse(saved.body);
      await client
        .delete(url + '/' + task.id)
        .set('Authorization', owner)
        .expect(404)
        .expect((r) => {
          expect(r.body.code).toBe('TASK_NOT_FOUND');
        });
      await client
        .delete('/api/warehouses/' + warehouseId)
        .set('Authorization', owner)
        .expect(204);
      expect(await getTestPrisma().taskRecord.count({ where: { warehouseId } })).toBe(0);
      await client
        .get(otherUrl)
        .set('Authorization', owner)
        .expect(200, { items: [task], total: 1 });
    });
    it.each([false, true])(
      'serializes simultaneous POSTs with the same key (different route: %s)',
      async (differentRoute) => {
        onTestFinished(synchronizeInserts());
        const client = request(app.getHttpServer());
        const owner = auth();
        const responses = await Promise.all(
          [body, differentRoute ? { ...body, toStationId: third } : body].map((payload) =>
            client.post(url).set('Authorization', owner).send(payload),
          ),
        );
        expect(responses.map((r) => r.status).sort()).toEqual(
          differentRoute ? [201, 409] : [200, 201],
        );
        const winner = taskSchema.parse(responses.find((r) => r.status === 201)?.body);
        const otherResponse = responses.find((r) => r.status !== 201);
        if (differentRoute)
          expect(apiErrorSchema.parse(otherResponse?.body).code).toBe('IDEMPOTENCY_KEY_CONFLICT');
        else expect(otherResponse?.body).toEqual(winner);
        expect(await list.execute(page)).toEqual({ items: [winner], total: 1 });
        expect(publish.mock.calls).toEqual([[warehouseId, events.taskCreated, winner]]);
      },
    );
    it('scopes the same key to each owner in one warehouse', async () => {
      const db = getTestPrisma();
      const secondOwner = 'second-owner';
      await db.user.upsert({
        where: { id: secondOwner },
        update: {},
        create: {
          id: secondOwner,
          email: 'second-owner@fixture.invalid',
          name: 'Second owner',
          passwordHash: 'unused',
        },
      });
      await db.warehouseMember.create({
        data: { warehouseId, userId: secondOwner, role: 'OWNER' },
      });
      const client = request(app.getHttpServer());
      const post = (owner: string, payload: typeof body) =>
        client.post(url).set('Authorization', auth(owner)).send(payload);
      const alternate = { ...body, toStationId: third };
      const [a, b] = await Promise.all([
        post('owner', body).expect(201),
        post(secondOwner, alternate).expect(201),
      ]);
      expect(a.body).toMatchObject({ createdBy: 'owner', toStationId });
      expect(b.body).toMatchObject({ createdBy: secondOwner, toStationId: third });
      expect(a.body.id).not.toBe(b.body.id);
      await post('owner', body).expect(200, a.body);
      await post(secondOwner, alternate).expect(200, b.body);
      await post(secondOwner, body).expect(409);
      expect(await db.taskRecord.count({ where: { warehouseId } })).toBe(2);
    });
    it('returns a retryable error after three unsuccessful insert attempts', async () => {
      const repo = app.get(TaskRepository);
      const insert = vi.spyOn(repo, 'insertIfAbsent').mockResolvedValue(null);
      const lookup = vi.spyOn(repo, 'findByKey');
      onTestFinished(() => {
        insert.mockRestore();
        lookup.mockRestore();
      });
      const response = await request(app.getHttpServer())
        .post(url)
        .set('Authorization', auth())
        .send(body)
        .expect(503);
      expect(apiErrorSchema.parse(response.body).code).toBe('SERVICE_UNAVAILABLE');
      expect(insert).toHaveBeenCalledTimes(3);
      expect(lookup.mock.calls).toEqual(
        Array.from({ length: 4 }, () => [warehouseId, 'owner', body.idempotencyKey]),
      );
      expect(await list.execute(page)).toEqual({ items: [], total: 0 });
      expect(publish).not.toHaveBeenCalled();
    });
    it('creates, replays, lists and deletes with the documented statuses', async () => {
      const client = request(app.getHttpServer());
      const owner = auth();
      const created = await client.post(url).set('Authorization', owner).send(body).expect(201);
      const task = taskSchema.parse(created.body);
      expect(created.body).toEqual(task);
      await client.post(url).set('Authorization', owner).send(body).expect(200, task);
      await client
        .get(url + '?limit=1&offset=0')
        .set('Authorization', auth('observer'))
        .expect(200, { items: [task], total: 1 });
      await client
        .post(url)
        .set('Authorization', owner)
        .send({ ...body, toStationId: third })
        .expect(409)
        .expect((r) => {
          expect(r.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
        });
      await client
        .delete(url + '/' + task.id)
        .set('Authorization', auth('observer'))
        .expect(403);
      await client
        .delete(url + '/' + task.id)
        .set('Authorization', owner)
        .expect(204, '');
      await client
        .delete(url + '/' + task.id)
        .set('Authorization', owner)
        .expect(404)
        .expect((r) => {
          expect(r.body.code).toBe('TASK_NOT_FOUND');
        });
    });
    it('checks credentials, validation and station errors', async () => {
      const client = request(app.getHttpServer());
      await client.get(url).expect(401);
      await client.get(url).set('Authorization', auth('visitor')).expect(404);
      await client.post(url).set('Authorization', auth('observer')).send(body).expect(403);
      await client
        .get(url + '?limit=101')
        .set('Authorization', auth())
        .expect(400);
      await client
        .delete(url + '/bad')
        .set('Authorization', auth())
        .expect(400);
      for (const [payload, status, code] of [
        [{ ...body, toStationId: fromStationId }, 400, 'TASK_SAME_STATIONS'],
        [{ ...body, idempotencyKey: '' }, 400, 'VALIDATION_ERROR'],
        [{ ...body, fromStationId: randomUUID() }, 404, 'STATION_NOT_FOUND'],
      ] as const) {
        const response = await client
          .post(url)
          .set('Authorization', auth())
          .send(payload)
          .expect(status);
        expect(apiErrorSchema.parse(response.body).code).toBe(code);
      }
    });
    it('returns confirmation params over HTTP and accepts a confirmed retry', async () => {
      const client = request(app.getHttpServer());
      await client.post(url).set('Authorization', auth()).send(body).expect(201);
      const operation = { type: 'removeStation', stationId: fromStationId };
      const path = '/api/maps/' + mapId + '/operations';
      const res = await client
        .post(path)
        .set('Authorization', auth())
        .send({ expectedVersion: 0, operation })
        .expect(409);
      const { confirmationToken } = stationInUseParamsSchema.parse(
        apiErrorSchema.parse(res.body).details?.[0]?.params,
      );
      await client
        .post(path)
        .set('Authorization', auth())
        .send({ expectedVersion: 0, operation: { ...operation, confirm: true, confirmationToken } })
        .expect(200);
      await client.get(url).set('Authorization', auth()).expect(200, { items: [], total: 0 });
    });
    it('generates OpenAPI paths, DTOs and pagination parameters', () => {
      const doc = cleanupOpenApiDoc(
        SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build()),
      );
      const path = '/api/warehouses/{id}/tasks';
      expect(doc.paths[path + '/order']?.put?.responses['409']).toBeDefined();
      const routes = doc.paths[path];
      expect(routes?.post?.requestBody).toBeDefined();
      expect(Object.keys(routes?.post?.responses ?? {})).toEqual(
        expect.arrayContaining(['200', '201', '400', '401', '403', '404', '409']),
      );
      expect(routes?.get?.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'id', in: 'path' }),
          expect.objectContaining({ name: 'limit', in: 'query' }),
          expect.objectContaining({ name: 'offset', in: 'query' }),
        ]),
      );
      expect(doc.paths[path + '/{taskId}']?.delete?.responses['204']).toBeDefined();
      expect(doc.components?.schemas?.TaskDto).toBeDefined();
    });
  });
});
