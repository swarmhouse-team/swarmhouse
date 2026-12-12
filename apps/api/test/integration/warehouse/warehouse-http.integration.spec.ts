import { CqrsModule } from '@nestjs/cqrs';
import { io, type Socket } from 'socket.io-client';
import { SOCKET_ENGINE_PATH, WAREHOUSE_REALTIME_EVENTS as events } from '@robots/shared';
import { AppSocketIoAdapter } from '../../../src/common/socket/app-socket-io.adapter';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Prisma } from '../../../src/generated/prisma/client';
import {
  apiErrorSchema,
  createWarehouseResponseSchema,
  editWarehouseMapResponseSchema,
  listWarehousesResponseSchema,
  mapVersionConflictErrorSchema,
  renameWarehouseResponseSchema,
  warehouseMapBodySchema,
  type CreateWarehouseResponse,
} from '@robots/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { httpProviders } from '../../../src/common/http/http.providers';
import { CachePort } from '../../../src/cache/application/ports/cache.port';
import { MemoryCache } from '../../../src/cache/infrastructure/memory/memory-cache';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { WarehouseModule } from '../../../src/modules/warehouse/warehouse.module';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from './clean-warehouse-tables';

const ABSENT_ID = '99999999-9999-4999-8999-999999999999';

function warehouseSocket(url: string, token?: string): Socket {
  return io(url, {
    auth: { token },
    autoConnect: false,
    path: SOCKET_ENGINE_PATH,
    transports: ['websocket'],
    reconnection: false,
    extraHeaders: { Origin: 'http://fixture.local' },
  });
}

function connectSocket(socket: Socket): Promise<Socket> {
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
    socket.connect();
  });
}

describe('warehouse HTTP on the test database', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_ACCESS_SECRET: 'fixture-secret', JWT_ACCESS_TTL: '5m' })],
        }),
        CqrsModule.forRoot(),
        WarehouseModule,
      ],
      providers: [...httpProviders],
    })
      .overrideProvider(CachePort)
      .useValue(new MemoryCache({ maxEntries: 100 }))
      .overrideProvider(PrismaService)
      .useValue(getTestPrisma())
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    currentApp = app;
    app.setGlobalPrefix('api');
    app.useWebSocketAdapter(new AppSocketIoAdapter(app, ['http://fixture.local']));
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(async () => {
    await cleanWarehouseTables();
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  it('creates a warehouse and an empty map at version 0', async () => {
    const response = await authenticated(app.getHttpServer())
      .post('/api/warehouses')
      .send({ name: 'dock' });

    expect(response.status).toBe(201);
    const created = createWarehouseResponseSchema.parse(response.body);
    expect(created).toMatchObject({ name: 'dock', version: 0 });
    expect(z.uuid().parse(created.warehouseId)).toBe(created.warehouseId);
    expect(z.uuid().parse(created.mapId)).toBe(created.mapId);

    const warehouse = await getTestPrisma().warehouseRecord.findUnique({
      where: { id: created.warehouseId },
      include: { map: true },
    });
    expect(warehouse).toMatchObject({ name: 'dock' });
    expect(warehouse?.map).toMatchObject({
      id: created.mapId,
      warehouseId: created.warehouseId,
      version: 0,
    });
  });

  it('authenticates socket handshakes and enforces roles on subscribe and edit', async () => {
    const jwt = new JwtService({ secret: 'fixture-secret' });
    const created = await createWarehouse();
    await getTestPrisma().warehouseMember.create({
      data: { warehouseId: created.warehouseId, userId: 'observer', role: 'OBSERVER' },
    });
    const url = (await app.getUrl()) + '/warehouse';
    const sockets: Socket[] = [];
    function connect(token?: string): Promise<Socket> {
      const socket = warehouseSocket(url, token);
      sockets.push(socket);
      return connectSocket(socket);
    }
    try {
      for (const token of [undefined, 'invalid', jwt.sign({ sub: 'owner' }, { expiresIn: -5 })])
        await expect(connect(token)).rejects.toThrow('Unauthorized');
      const asUser = (sub: string) =>
        connect(jwt.sign({ sub, email: sub + '@fixture.invalid' }, { expiresIn: 60 }));
      const [owner, observer, visitor] = await Promise.all([
        asUser('owner'),
        asUser('observer'),
        asUser('visitor'),
      ]);
      const subscribe = { warehouseId: created.warehouseId };
      const edit = {
        mapId: created.mapId,
        expectedVersion: 0,
        operation: { type: 'addObstacle', position: { x: 1, y: 1 } },
      };
      for (const client of [owner, observer])
        expect(await client.timeout(2000).emitWithAck(events.subscribe, subscribe)).toEqual({
          ok: true,
        });
      expect(await visitor.timeout(2000).emitWithAck(events.subscribe, subscribe)).toMatchObject({
        ok: false,
        error: { code: 'WAREHOUSE_NOT_FOUND' },
      });
      expect(await visitor.timeout(2000).emitWithAck(events.mapEdit, edit)).toMatchObject({
        ok: false,
        error: { code: 'MAP_NOT_FOUND' },
      });
      const changed = new Promise((resolve) => observer.once(events.mapChanged, resolve));
      expect(await owner.timeout(2000).emitWithAck(events.mapEdit, edit)).toMatchObject({
        ok: true,
      });
      await expect(changed).resolves.toMatchObject({ mapId: created.mapId, version: 1 });
      for (const [client, code] of [
        [observer, 'FORBIDDEN'],
        [owner, 'MAP_VERSION_CONFLICT'],
      ] as const) {
        expect(await client.timeout(2000).emitWithAck(events.mapEdit, edit)).toMatchObject({
          ok: false,
          error: { code },
        });
      }
    } finally {
      for (const socket of sockets) socket.close();
    }
  });

  it('disconnects a subscribed socket when its access JWT expires', async () => {
    const { warehouseId } = await createWarehouse();
    const url = (await app.getUrl()) + '/warehouse';
    const exp = Math.ceil(Date.now() / 1000) + 3;
    const jwt = new JwtService({ secret: 'fixture-secret' });
    const socket = warehouseSocket(
      url,
      jwt.sign({ sub: 'owner', email: 'owner@fixture.invalid', exp }),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const disconnected = new Promise<{ reason: string; at: number }>((resolve, reject) => {
        socket.once('disconnect', (reason) => resolve({ reason, at: Date.now() }));
        timer = setTimeout(() => reject(new Error('Timed out waiting for disconnect')), 7000);
      });
      const subscribe = async () => {
        await connectSocket(socket);
        expect(await socket.timeout(2000).emitWithAck(events.subscribe, { warehouseId })).toEqual({
          ok: true,
        });
      };
      const [, event] = await Promise.all([subscribe(), disconnected]);
      expect(event.reason).toBe('io server disconnect');
      expect(event.at).toBeGreaterThanOrEqual(exp * 1000);
    } finally {
      clearTimeout(timer);
      socket.close();
    }
  });

  it('isolates lists, warm details and map writes by membership', async () => {
    const created = await createWarehouse();
    const server = app.getHttpServer();
    const visitor = authenticated(server, 'visitor'),
      observer = authenticated(server, 'observer'),
      owner = authenticated(server);
    const other = createWarehouseResponseSchema.parse(
      (await visitor.post('/api/warehouses').send({ name: 'Other' }).expect(201)).body,
    );
    await getTestPrisma().warehouseMember.create({
      data: { warehouseId: created.warehouseId, userId: 'observer', role: 'OBSERVER' },
    });
    for (const [client, id, role] of [
      [owner, created.warehouseId, 'owner'],
      [visitor, other.warehouseId, 'owner'],
      [observer, created.warehouseId, 'observer'],
      [visitor, other.warehouseId, 'owner'],
    ] as const) {
      const res = await client.get('/api/warehouses').expect(200);
      const { items } = listWarehousesResponseSchema.parse(res.body);
      expect(items.map(({ warehouseId, myRole }) => [warehouseId, myRole])).toEqual([[id, role]]);
    }
    const path = '/api/warehouses/' + created.warehouseId;
    const edits = '/api/maps/' + created.mapId + '/operations';
    const body = {
      expectedVersion: 0,
      operation: { type: 'addObstacle', position: { x: 1, y: 1 } },
    };
    await observer.get(path).expect(200);
    await observer.get(path + '/map').expect(200);
    for (const route of [path, path + '/map']) {
      const absent = await visitor.get(route.replace(created.warehouseId, ABSENT_ID)).expect(404);
      expect((await visitor.get(route).expect(404)).body).toEqual(absent.body);
    }
    await visitor.patch(path).send({ name: 'changed' }).expect(404);
    await visitor.delete(path).expect(404);
    await visitor.post(edits).send(body).expect(404);
    await observer.patch(path).send({ name: 'changed' }).expect(403);
    await observer.delete(path).expect(403);
    await owner.post(edits).send(body).expect(200);
    await observer.post(edits).send(body).expect(403);
    await owner.post(edits).send(body).expect(409);
    const guest = request(server);
    for (const call of [
      guest.get('/api/warehouses'),
      guest.post('/api/warehouses'),
      guest.get(path),
      guest.get(path + '/map'),
      guest.delete(path),
      guest.patch(path),
      guest.post(edits),
    ])
      await call.expect(401);
  });

  it('reads the warehouse map', async () => {
    const created = await createWarehouse();

    const response = await authenticated(app.getHttpServer()).get(
      `/api/warehouses/${created.warehouseId}/map`,
    );

    expect(response.status).toBe(200);
    expect(warehouseMapBodySchema.parse(response.body)).toEqual({
      mapId: created.mapId,
      warehouseId: created.warehouseId,
      version: 0,
      width: 20,
      height: 20,
      obstacles: [],
      robots: [],
      stations: [],
    });
  });

  it('renames the warehouse and leaves the map unchanged', async () => {
    const created = await createWarehouse();
    const before = await storedMap(created.mapId);

    const response = await authenticated(app.getHttpServer())
      .patch(`/api/warehouses/${created.warehouseId}`)
      .send({ name: 'north' });

    expect(response.status).toBe(200);
    expect(renameWarehouseResponseSchema.parse(response.body)).toEqual({
      warehouseId: created.warehouseId,
      name: 'north',
    });
    const warehouse = await getTestPrisma().warehouseRecord.findUnique({
      where: { id: created.warehouseId },
    });
    expect(warehouse?.name).toBe('north');
    expect(await storedMap(created.mapId)).toEqual(before);
  });

  it('places a robot, raises the version, and matches a later read', async () => {
    const created = await createWarehouse();

    const response = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: 0,
        operation: { type: 'placeRobot', name: 'loader', position: { x: 3, y: 4 } },
      });

    expect(response.status).toBe(200);
    const edited = editWarehouseMapResponseSchema.parse(response.body);
    expect(edited.changed).toBe(true);
    expect(edited.createdId).toBeDefined();
    expect(z.uuid().parse(edited.createdId)).toBe(edited.createdId);
    expect(edited.map).toMatchObject({
      mapId: created.mapId,
      warehouseId: created.warehouseId,
      version: 1,
      robots: [{ id: edited.createdId, name: 'loader', x: 3, y: 4 }],
    });

    const stored = await storedMap(created.mapId);
    expect(stored.version).toBe(1);
    expect(stored.content).toMatchObject({
      robots: [{ id: edited.createdId, name: 'loader', x: 3, y: 4 }],
    });

    const read = await authenticated(app.getHttpServer()).get(
      `/api/warehouses/${created.warehouseId}/map`,
    );
    expect(warehouseMapBodySchema.parse(read.body)).toEqual(edited.map);
  });

  it('deletes the warehouse and the map', async () => {
    const created = await createWarehouse();

    const response = await authenticated(app.getHttpServer()).delete(
      `/api/warehouses/${created.warehouseId}`,
    );

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(
      await getTestPrisma().warehouseRecord.findUnique({ where: { id: created.warehouseId } }),
    ).toBeNull();
    expect(
      await getTestPrisma().warehouseMapRecord.findUnique({ where: { id: created.mapId } }),
    ).toBeNull();
  });

  it('a version conflict leaves the map unchanged and a read returns the current one', async () => {
    const created = await createWarehouse();
    const placed = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: 0,
        operation: { type: 'addObstacle', position: { x: 2, y: 3 } },
      });
    expect(placed.status).toBe(200);
    const current = editWarehouseMapResponseSchema.parse(placed.body);
    const before = await storedMap(created.mapId);

    const conflict = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: 0,
        operation: { type: 'addObstacle', position: { x: 5, y: 5 } },
      });

    expect(conflict.status).toBe(409);
    expect(mapVersionConflictErrorSchema.parse(conflict.body)).toEqual({
      code: 'MAP_VERSION_CONFLICT',
      message: 'The map version is stale. Read the map again and repeat the command.',
    });
    expect(apiErrorSchema.parse(conflict.body)).toEqual(conflict.body);
    const serialized = JSON.stringify(conflict.body);
    expect(serialized).not.toContain('expectedVersion');
    expect(serialized).not.toContain('actualVersion');
    expect(await storedMap(created.mapId)).toEqual(before);

    const read = await authenticated(app.getHttpServer()).get(
      `/api/warehouses/${created.warehouseId}/map`,
    );
    expect(warehouseMapBodySchema.parse(read.body)).toEqual(current.map);
  });

  it('a move onto the same cell does not change the version or the content', async () => {
    const created = await createWarehouse();
    const placed = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: 0,
        operation: { type: 'placeRobot', name: 'loader', position: { x: 3, y: 4 } },
      });
    const placedBody = editWarehouseMapResponseSchema.parse(placed.body);
    const before = await storedMap(created.mapId);

    const response = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: placedBody.map.version,
        operation: {
          type: 'moveRobot',
          robotId: placedBody.createdId,
          position: { x: 3, y: 4 },
        },
      });

    expect(response.status).toBe(200);
    expect(editWarehouseMapResponseSchema.parse(response.body)).toMatchObject({
      changed: false,
      map: placedBody.map,
    });
    expect(await storedMap(created.mapId)).toEqual(before);
  });

  it('invalid input returns 400 and does not write to the database', async () => {
    const unknownOperation = await authenticated(app.getHttpServer())
      .post(`/api/maps/${ABSENT_ID}/operations`)
      .send({ expectedVersion: 0, operation: { type: 'replaceMap' } });
    const extraField = await authenticated(app.getHttpServer())
      .post('/api/warehouses')
      .send({ name: 'dock', extra: true });
    const badType = await authenticated(app.getHttpServer())
      .post('/api/warehouses')
      .send({ name: 1 });
    const badPath = await authenticated(app.getHttpServer()).get('/api/warehouses/wh-1/map');

    for (const response of [unknownOperation, extraField, badType, badPath]) {
      expect(response.status).toBe(400);
      expect(apiErrorSchema.parse(response.body).code).toBe('VALIDATION_ERROR');
    }
    expect(await getTestPrisma().warehouseRecord.count()).toBe(0);
    expect(await getTestPrisma().warehouseMapRecord.count()).toBe(0);
  });

  it('a valid but missing warehouse and map return 404', async () => {
    const map = await authenticated(app.getHttpServer()).get(`/api/warehouses/${ABSENT_ID}/map`);
    const warehouse = await authenticated(app.getHttpServer())
      .patch(`/api/warehouses/${ABSENT_ID}`)
      .send({ name: 'north' });

    expect(map.status).toBe(404);
    expect(apiErrorSchema.parse(map.body)).toEqual({
      code: 'MAP_NOT_FOUND',
      message: 'Warehouse map was not found',
    });
    expect(warehouse.status).toBe(404);
    expect(apiErrorSchema.parse(warehouse.body)).toEqual({
      code: 'WAREHOUSE_NOT_FOUND',
      message: 'Warehouse was not found',
    });
  });

  it('an occupied cell returns 422 and does not change the map', async () => {
    const created = await createWarehouse();
    const placed = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: 0,
        operation: { type: 'placeRobot', name: 'loader', position: { x: 3, y: 4 } },
      });
    expect(placed.status).toBe(200);
    const before = await storedMap(created.mapId);

    const response = await authenticated(app.getHttpServer())
      .post(`/api/maps/${created.mapId}/operations`)
      .send({
        expectedVersion: 1,
        operation: { type: 'placeRobot', name: 'spare', position: { x: 3, y: 4 } },
      });

    expect(response.status).toBe(422);
    expect(apiErrorSchema.parse(response.body)).toEqual({
      code: 'CELL_OCCUPIED',
      message: 'Cell is occupied',
    });
    expect(await storedMap(created.mapId)).toEqual(before);
  });

  it('corrupt content returns a safe 500', async () => {
    const created = await createWarehouse();
    await getTestPrisma().warehouseMapRecord.update({
      where: { id: created.mapId },
      data: { content: { width: 20 } },
    });

    const response = await authenticated(app.getHttpServer()).get(
      `/api/warehouses/${created.warehouseId}/map`,
    );

    expect(response.status).toBe(500);
    expect(apiErrorSchema.parse(response.body)).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    });
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('INVALID_STORED_FORMAT');
    expect(serialized).not.toContain('stack');
    expect(serialized).not.toContain('prisma');
    expect(serialized).not.toContain(created.mapId);
  });
});

async function createWarehouse(): Promise<CreateWarehouseResponse> {
  const response = await authenticated(appServer()).post('/api/warehouses').send({ name: 'dock' });
  expect(response.status).toBe(201);
  return createWarehouseResponseSchema.parse(response.body);
}

function appServer(): Parameters<typeof request>[0] {
  return currentApp.getHttpServer();
}

let currentApp: INestApplication;

async function storedMap(mapId: string): Promise<{ version: number; content: Prisma.JsonValue }> {
  return getTestPrisma().warehouseMapRecord.findUniqueOrThrow({
    where: { id: mapId },
    select: { version: true, content: true },
  });
}

function authenticated(server: Parameters<typeof request>[0], sub = 'owner') {
  const jwt = new JwtService({ secret: 'fixture-secret' });
  return request
    .agent(server)
    .set(
      'Authorization',
      'Bearer ' + jwt.sign({ sub, email: sub + '@fixture.invalid' }, { expiresIn: 300 }),
    );
}
