import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  createWarehouseResponseSchema,
  startSimulationResponseSchema,
  pauseSimulationResponseSchema,
  stopSimulationResponseSchema,
  apiErrorSchema,
} from '@robots/shared';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CachePort } from '../../../src/cache/application/ports/cache.port';
import { MemoryCache } from '../../../src/cache/infrastructure/memory/memory-cache';
import { httpProviders } from '../../../src/common/http/http.providers';
import { AppSocketIoAdapter } from '../../../src/common/socket/app-socket-io.adapter';
import { PrismaService } from '../../../src/prisma/prisma.service';

import { WarehouseModule } from '../../../src/modules/warehouse/warehouse.module';
import { SimulationRuntimeModule } from '../../../src/modules/simulation-runtime/simulation-runtime.module';
import { SimulationStateStore } from '../../../src/modules/simulation-runtime/application/ports/simulation-state.store';

import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from '../warehouse/clean-warehouse-tables';
import { CqrsModule } from '@nestjs/cqrs';
import { PrismaTransaction } from '../../../src/common/infrastructure/prisma-transaction';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

const REDIS_URL = process.env.SIMULATION_TEST_REDIS_URL;
const REDIS_PREFIX = `simulation-http-test:${randomUUID()}:`;
const JWT_SECRET = 'fixture-secret';

const TICK_INTERVAL_MS = 200;
const HEARTBEAT_TTL_MS = 15_000;

const ABSENT_ID = '99999999-9999-4999-8999-999999999999';

describe.skipIf(!REDIS_URL)('simulation HTTP integration', () => {
  let app: INestApplication;
  let store: SimulationStateStore;

  const warehouseIds = new Set<string>();
  const allWarehouseIds = new Set<string>();

  async function bootApp(): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              JWT_ACCESS_SECRET: JWT_SECRET,
              JWT_ACCESS_TTL: '5m',

              CACHE_DRIVER: 'memory',
              CACHE_MEMORY_MAX_ENTRIES: 100,

              SIMULATION_REDIS_URL: REDIS_URL,
              SIMULATION_KEY_PREFIX: REDIS_PREFIX,
              SIMULATION_LOCK_TTL_MS: 10_000,
              SIMULATION_HEARTBEAT_TTL_MS: HEARTBEAT_TTL_MS,
              SIMULATION_TICK_INTERVAL_MS: TICK_INTERVAL_MS,
              SIMULATION_CARGO_HANDLING_TICKS: 2,
              SIMULATION_MAX_SEARCH_TICKS: 100,
            }),
          ],
        }),
        CqrsModule.forRoot(),
        WarehouseModule,
        SimulationRuntimeModule,
      ],
      providers: [...httpProviders],
    })
      .overrideProvider(CachePort)
      .useValue(new MemoryCache({ maxEntries: 100 }))
      .overrideProvider(PrismaService)
      .useValue(getTestPrisma())
      .compile();

    app = moduleRef.createNestApplication({ logger: false });

    app.setGlobalPrefix('api');
    app.useWebSocketAdapter(new AppSocketIoAdapter(app, ['http://fixture.local']));

    await app.listen(0, '127.0.0.1');

    store = app.get(SimulationStateStore);
  }

  beforeAll(bootApp);

  async function restartApp(): Promise<void> {
    await app.close();
    await bootApp();
  }

  beforeEach(async () => {
    await cleanWarehouseTables();
  });

  afterEach(async () => {
    try {
      for (const warehouseId of warehouseIds) {
        const warehouse = await getTestPrisma().warehouseRecord.findUnique({
          where: { id: warehouseId },
          select: { id: true },
        });

        if (warehouse) {
          await authenticated().post(path(warehouseId, 'stop')).expect(200);
        }

        expect(await store.get(warehouseId)).toBeNull();
      }
    } finally {
      warehouseIds.clear();
    }
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      try {
        if (REDIS_URL && allWarehouseIds.size > 0) {
          const redis = new Redis(REDIS_URL, {
            lazyConnect: true,
            connectTimeout: 2000,
            commandTimeout: 2000,
            retryStrategy: () => null,
          });

          try {
            await redis.connect();

            const keys = [...allWarehouseIds].flatMap((warehouseId) => [
              `${REDIS_PREFIX}warehouse:${warehouseId}:run`,
              `${REDIS_PREFIX}warehouse:${warehouseId}:lock`,
              `${REDIS_PREFIX}warehouse:${warehouseId}:heartbeat`,
            ]);

            await redis.del(...keys);
          } finally {
            redis.disconnect();
          }
        }
      } finally {
        await disconnectTestPrisma();
      }
    }
  });

  function authenticated(sub = 'owner') {
    const jwt = new JwtService({ secret: JWT_SECRET });

    return request.agent(app.getHttpServer()).set(
      'Authorization',
      'Bearer ' +
        jwt.sign(
          {
            sub,
            email: `${sub}@fixture.invalid`,
          },
          { expiresIn: 300 },
        ),
    );
  }

  function path(warehouseId: string, command: 'start' | 'pause' | 'stop'): string {
    return `/api/warehouses/${warehouseId}/simulation/${command}`;
  }

  async function createWarehouse() {
    const response = await authenticated()
      .post('/api/warehouses')
      .send({ name: 'simulation test warehouse' })
      .expect(201);

    const created = createWarehouseResponseSchema.parse(response.body);

    warehouseIds.add(created.warehouseId);
    allWarehouseIds.add(created.warehouseId);

    return created;
  }

  async function readRunning(warehouseId: string) {
    const run = await store.get(warehouseId);

    if (run?.status !== 'running') {
      throw new Error('Expected a running simulation');
    }

    return run;
  }

  async function readPaused(warehouseId: string) {
    const run = await store.get(warehouseId);

    if (run?.status !== 'paused') {
      throw new Error('Expected a paused simulation');
    }

    return run;
  }

  async function waitForTick(warehouseId: string, previousTick: number) {
    await vi.waitFor(
      async () => {
        const run = await readRunning(warehouseId);

        expect(run.state.tick).toBeGreaterThan(previousTick);
      },
      {
        timeout: 5000,
        interval: 25,
      },
    );

    return readRunning(warehouseId);
  }

  function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function withWarehouseLock<T>(
    warehouseId: string,
    operation: (token: string) => Promise<T>,
  ): Promise<T> {
    const token = randomUUID();

    await vi.waitFor(
      async () => {
        expect(await store.tryAcquire(warehouseId, token)).toBe(true);
      },
      { timeout: 5_000, interval: 25 },
    );

    try {
      return await operation(token);
    } finally {
      expect(await store.release(warehouseId, token)).toBe(true);
    }
  }

  async function expireHeartbeat(warehouseId: string): Promise<void> {
    const redis = new Redis(REDIS_URL!, {
      lazyConnect: true,
      connectTimeout: 2000,
      commandTimeout: 2000,
      retryStrategy: () => null,
    });

    try {
      await redis.connect();

      const key = `${REDIS_PREFIX}warehouse:${warehouseId}:heartbeat`;

      expect(await redis.pexpire(key, 1)).toBe(1);

      await vi.waitFor(
        async () => {
          expect(await redis.get(key)).toBeNull();
        },
        { timeout: 2_000, interval: 20 },
      );
    } finally {
      redis.disconnect();
    }
  }

  function warehousePath(warehouseId: string): string {
    return `/api/warehouses/${warehouseId}`;
  }

  async function expectWarehousePresent(warehouseId: string): Promise<void> {
    const warehouse = await getTestPrisma().warehouseRecord.findUnique({
      where: { id: warehouseId },
    });

    const map = await getTestPrisma().warehouseMapRecord.findUnique({
      where: { warehouseId },
    });

    expect(warehouse).not.toBeNull();
    expect(map).not.toBeNull();
  }

  async function expectWarehouseDeleted(warehouseId: string): Promise<void> {
    const warehouse = await getTestPrisma().warehouseRecord.findUnique({
      where: { id: warehouseId },
    });

    const map = await getTestPrisma().warehouseMapRecord.findUnique({
      where: { warehouseId },
    });

    expect(warehouse).toBeNull();
    expect(map).toBeNull();
    expect(await store.get(warehouseId)).toBeNull();
  }

  function createRedisClient(): Redis {
    return new Redis(REDIS_URL!, {
      lazyConnect: true,
      connectTimeout: 2000,
      commandTimeout: 2000,
      retryStrategy: () => null,
    });
  }

  function sendStartOrDelete(warehouseId: string, command: 'start' | 'delete') {
    const owner = authenticated();

    const pending =
      command === 'start'
        ? owner.post(path(warehouseId, 'start'))
        : owner.delete(warehousePath(warehouseId));

    return pending.then((response) => response);
  }

  function holdFirstSimulationRead(warehouseId: string) {
    const read = store.get.bind(store);
    const transaction = app.get(PrismaTransaction);

    let entered = false;
    let blockerPid: number | undefined;
    let release!: () => void;

    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const spy = vi.spyOn(store, 'get').mockImplementation(async (id) => {
      const current = await read(id);

      if (id === warehouseId && !entered) {
        expect(transaction.isActive).toBe(true);

        const rows = await transaction.db.$queryRaw<{ pid: number }[]>`
        SELECT pg_backend_pid() AS pid
      `;

        blockerPid = rows[0]?.pid;
        entered = true;

        await gate;
      }

      return current;
    });

    return {
      async waitUntilEntered(): Promise<void> {
        await vi.waitFor(
          () => {
            expect(entered).toBe(true);
          },
          { timeout: 2_000, interval: 20 },
        );
      },

      getBlockerPid(): number {
        if (blockerPid === undefined) {
          throw new Error('Expected PostgreSQL transaction PID');
        }

        return blockerPid;
      },

      release,

      restore(): void {
        spy.mockRestore();
      },
    };
  }

  async function waitForPostgresLockWait(blockerPid: number): Promise<void> {
    await vi.waitFor(
      async () => {
        const rows = await getTestPrisma().$queryRaw<{ waiting: boolean }[]>`
        SELECT EXISTS (
          SELECT 1
          FROM pg_stat_activity
          WHERE datname = current_database()
            AND wait_event_type = 'Lock'
            AND query LIKE '%FOR UPDATE%'
            AND ${blockerPid}::integer = ANY(pg_blocking_pids(pid))
        ) AS waiting
      `;

        expect(rows[0]?.waiting).toBe(true);
      },
      { timeout: 2_000, interval: 25 },
    );
  }

  it('documents lifecycle transitions and warehouse deletion errors in OpenAPI', () => {
    const doc = cleanupOpenApiDoc(
      SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build()),
    );

    const warehousePath = '/api/warehouses/{warehouseId}';
    const simulationPath = `${warehousePath}/simulation`;

    const start = doc.paths[`${simulationPath}/start`]?.post;
    const pause = doc.paths[`${simulationPath}/pause`]?.post;
    const stop = doc.paths[`${simulationPath}/stop`]?.post;
    const remove = doc.paths[warehousePath]?.delete;

    expect(start).toBeDefined();
    expect(pause).toBeDefined();
    expect(stop).toBeDefined();
    expect(remove).toBeDefined();

    const commonErrors = ['400', '401', '403', '404', '409', '500', '503'];

    for (const operation of [start, pause, stop]) {
      expect(operation?.responses['200']).toBeDefined();

      for (const status of commonErrors) {
        expect(operation?.responses[status]).toMatchObject({
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/SimulationApiErrorDto',
              },
            },
          },
        });
      }
    }

    expect(start?.responses['422']).toMatchObject({
      description: expect.stringContaining('SIMULATION_INITIALIZATION_FAILED'),
      content: {
        'application/json': {
          schema: {
            $ref: '#/components/schemas/SimulationApiErrorDto',
          },
        },
      },
    });

    expect(remove?.responses['204']).toBeDefined();

    for (const status of commonErrors) {
      expect(remove?.responses[status]).toMatchObject({
        content: {
          'application/json': {
            schema: {
              $ref: '#/components/schemas/WarehouseApiErrorDto',
            },
          },
        },
      });
    }

    expect(doc.components?.schemas?.SimulationApiErrorDto).toMatchObject({
      properties: {
        code: expect.any(Object),
        message: expect.any(Object),
      },
    });

    expect(doc.components?.schemas?.WarehouseApiErrorDto).toMatchObject({
      properties: {
        code: expect.any(Object),
        message: expect.any(Object),
      },
    });

    // Start transitions.

    for (const transition of [
      'idle → running',
      'paused → running',
      'running → running',
      'error → running',
      'interrupted → running',
    ]) {
      expect(start?.description).toContain(transition);
    }

    expect(start?.description).toContain('Forbidden transitions');
    expect(start?.description).toContain('first call Stop');
    expect(start?.description).toContain('active heartbeat');

    // Pause transitions.

    for (const transition of [
      'running → paused',
      'paused → paused',
      'idle → paused',
      'error → paused',
      'interrupted → paused',
    ]) {
      expect(pause?.description).toContain(transition);
    }

    expect(pause?.description).toContain('Forbidden transitions');

    // Stop transitions.

    for (const transition of [
      'running → idle',
      'paused → idle',
      'error → idle',
      'interrupted → idle',
      'idle → idle',
    ]) {
      expect(stop?.description).toContain(transition);
    }

    expect(stop?.description).toContain('safely resets confirmed corrupt simulation state');

    // Simulation conflict codes.

    for (const operation of [start, pause, stop]) {
      for (const code of ['SIMULATION_BUSY', 'SIMULATION_STATE_CONFLICT']) {
        expect(operation?.responses['409']).toMatchObject({
          description: expect.stringContaining(code),
        });
      }

      expect(operation?.responses['503']).toMatchObject({
        description: expect.stringContaining('SERVICE_UNAVAILABLE'),
      });
    }

    for (const operation of [start, pause]) {
      expect(operation?.responses['409']).toMatchObject({
        description: expect.stringContaining('SIMULATION_INVALID_TRANSITION'),
      });
    }

    expect(stop?.responses['409']).not.toMatchObject({
      description: expect.stringContaining('SIMULATION_INVALID_TRANSITION'),
    });

    // Warehouse deletion.

    expect(remove?.description).toContain('only when the simulation is idle');

    expect(remove?.description).toContain('running, paused, in error, or interrupted');

    for (const code of ['WAREHOUSE_SIMULATION_ACTIVE', 'SIMULATION_BUSY']) {
      expect(remove?.responses['409']).toMatchObject({
        description: expect.stringContaining(code),
      });
    }

    expect(remove?.responses['503']).toMatchObject({
      description: expect.stringContaining('SERVICE_UNAVAILABLE'),
    });
  });

  it('starts, pauses, resumes, stops and starts a new simulation', async () => {
    const { warehouseId, mapId } = await createWarehouse();
    const owner = authenticated();

    await owner
      .post(`/api/maps/${mapId}/operations`)
      .send({
        expectedVersion: 0,
        operation: {
          type: 'placeRobot',
          name: 'loader',
          position: { x: 3, y: 4 },
        },
      })
      .expect(200);

    expect(await store.get(warehouseId)).toBeNull();

    // Start

    const started = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );

    const running = await waitForTick(warehouseId, 2);

    expect(running.id).toBe(started.runId);
    expect(running.state.robots).toHaveLength(1);

    // Pause

    const paused = pauseSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'pause')).expect(200)).body,
    );

    expect(paused.runId).toBe(started.runId);

    const pausedRun = await readPaused(warehouseId);

    await wait(TICK_INTERVAL_MS * 3);

    expect(await store.get(warehouseId)).toEqual(pausedRun);

    // Resume

    const resumed = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );

    expect(resumed.runId).toBe(started.runId);

    const resumedRun = await readRunning(warehouseId);

    expect(resumedRun.executionId).not.toBe(running.executionId);

    expect(resumedRun.state.tick).toBeGreaterThanOrEqual(pausedRun.state.tick);

    expect(resumedRun.state.robotConfigs).toEqual(pausedRun.state.robotConfigs);

    await waitForTick(warehouseId, pausedRun.state.tick);

    // Stop

    const stopped = stopSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'stop')).expect(200)).body,
    );

    expect(stopped).toEqual({
      warehouseId,
      status: 'idle',
    });

    expect(await store.get(warehouseId)).toBeNull();

    await wait(TICK_INTERVAL_MS * 3);

    expect(await store.get(warehouseId)).toBeNull();

    // Change the warehouse map after Stop

    await owner
      .post(`/api/maps/${mapId}/operations`)
      .send({
        expectedVersion: 1,
        operation: {
          type: 'addObstacle',
          position: { x: 1, y: 1 },
        },
      })
      .expect(200);

    // Start a new simulation using the updated map

    const restarted = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );

    expect(restarted.runId).not.toBe(started.runId);

    const newRun = await readRunning(warehouseId);

    expect(newRun.id).toBe(restarted.runId);

    expect(newRun.executionId).not.toBe(resumedRun.executionId);

    expect(newRun.state.grid.obstacles).toContainEqual({
      x: 1,
      y: 1,
    });
  });

  it('handles repeated and concurrent lifecycle commands', async () => {
    const { warehouseId } = await createWarehouse();
    const owner = authenticated();

    // Pause from idle is invalid

    const invalidPause = await owner.post(path(warehouseId, 'pause')).expect(409);

    expect(apiErrorSchema.parse(invalidPause.body).code).toBe('SIMULATION_INVALID_TRANSITION');

    expect(await store.get(warehouseId)).toBeNull();

    // Concurrent Start requests

    const starts = await Promise.all(
      Array.from({ length: 3 }, () => owner.post(path(warehouseId, 'start')).expect(200)),
    );

    const startResults = starts.map((response) =>
      startSimulationResponseSchema.parse(response.body),
    );

    expect(new Set(startResults.map((result) => result.runId)).size).toBe(1);

    const running = await readRunning(warehouseId);

    expect(running.id).toBe(startResults[0]!.runId);

    // Repeated Start preserves execution identity

    await owner.post(path(warehouseId, 'start')).expect(200);

    expect((await readRunning(warehouseId)).executionId).toBe(running.executionId);

    // Repeated Pause preserves the complete state

    await owner.post(path(warehouseId, 'pause')).expect(200);

    const paused = await readPaused(warehouseId);

    await owner.post(path(warehouseId, 'pause')).expect(200);

    expect(await store.get(warehouseId)).toEqual(paused);

    // Repeated Stop is idempotent

    for (let index = 0; index < 2; index++) {
      const response = await owner.post(path(warehouseId, 'stop')).expect(200);

      expect(stopSimulationResponseSchema.parse(response.body)).toEqual({
        warehouseId,
        status: 'idle',
      });

      expect(await store.get(warehouseId)).toBeNull();
    }
  });
  it('treats warehouse UUIDs with different casing as the same warehouse', async () => {
    const { warehouseId } = await createWarehouse();
    const uppercaseId = warehouseId.toUpperCase();
    const owner = authenticated();

    expect(uppercaseId).not.toBe(warehouseId);

    // Ensure cleanup even if UUID normalization regresses.
    warehouseIds.add(uppercaseId);
    allWarehouseIds.add(uppercaseId);

    // Concurrent Start with different UUID casing

    const [first, second] = await Promise.all([
      owner.post(path(warehouseId, 'start')).expect(200),
      owner.post(path(uppercaseId, 'start')).expect(200),
    ]);

    const started = startSimulationResponseSchema.parse(first.body);

    expect(first.body).toEqual(started);
    expect(second.body).toEqual(started);
    expect(started.warehouseId).toBe(warehouseId);

    const running = await readRunning(warehouseId);

    expect(running.id).toBe(started.runId);

    // Repeated Start preserves execution identity

    const repeated = await owner.post(path(uppercaseId, 'start')).expect(200);

    expect(repeated.body).toEqual(started);

    expect((await readRunning(warehouseId)).executionId).toBe(running.executionId);

    await waitForTick(warehouseId, running.state.tick);

    // Pause using uppercase UUID

    const paused = await owner.post(path(uppercaseId, 'pause')).expect(200);

    expect(paused.body).toEqual({
      warehouseId,
      runId: started.runId,
      status: 'paused',
    });

    const pausedRun = await readPaused(warehouseId);

    await wait(TICK_INTERVAL_MS * 3);

    expect(await store.get(warehouseId)).toEqual(pausedRun);

    // Resume using lowercase UUID

    const resumed = await owner.post(path(warehouseId, 'start')).expect(200);

    expect(resumed.body).toEqual(started);

    const resumedRun = await readRunning(warehouseId);

    expect(resumedRun.executionId).not.toBe(running.executionId);

    await waitForTick(warehouseId, pausedRun.state.tick);

    // Stop using uppercase UUID

    const stopped = await owner.post(path(uppercaseId, 'stop')).expect(200);

    expect(stopped.body).toEqual({
      warehouseId,
      status: 'idle',
    });

    expect(await store.get(warehouseId)).toBeNull();

    await wait(TICK_INTERVAL_MS * 3);

    expect(await store.get(warehouseId)).toBeNull();
  });

  it('interrupts a running simulation after heartbeat expires and allows a new run after Stop', async () => {
    const { warehouseId } = await createWarehouse();
    const owner = authenticated();

    const started = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );

    await waitForTick(warehouseId, 0);

    // Hold the same warehouse lock as the Runner to prevent a tick
    // from renewing the heartbeat while it is being expired.
    const lastRunning = await withWarehouseLock(warehouseId, async () => {
      const running = await readRunning(warehouseId);

      expect(running.id).toBe(started.runId);
      expect(await store.hasActiveHeartbeat(warehouseId, running)).toBe(true);

      await expireHeartbeat(warehouseId);

      expect(await store.hasActiveHeartbeat(warehouseId, running)).toBe(false);
      expect(await store.get(warehouseId)).toEqual(running);

      return running;
    });

    const interrupted = {
      id: lastRunning.id,
      warehouseId,
      status: 'interrupted',
      state: lastRunning.state,
    };

    // No HTTP command is issued: the Runner itself must detect the loss.
    await vi.waitFor(
      async () => {
        expect(await store.get(warehouseId)).toEqual(interrupted);
      },
      { timeout: 5_000, interval: 25 },
    );

    await wait(TICK_INTERVAL_MS * 3);

    expect(await store.get(warehouseId)).toEqual(interrupted);

    for (const command of ['start', 'pause'] as const) {
      const response = await owner.post(path(warehouseId, command)).expect(409);

      expect(apiErrorSchema.parse(response.body).code).toBe('SIMULATION_INVALID_TRANSITION');
      expect(await store.get(warehouseId)).toEqual(interrupted);
    }

    const stopped = stopSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'stop')).expect(200)).body,
    );

    expect(stopped).toEqual({ warehouseId, status: 'idle' });
    expect(await store.get(warehouseId)).toBeNull();

    const restarted = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );

    expect(restarted.runId).not.toBe(started.runId);

    const newRun = await waitForTick(warehouseId, 0);

    expect(newRun.id).toBe(restarted.runId);
    expect(newRun.executionId).not.toBe(lastRunning.executionId);
    expect(await store.hasActiveHeartbeat(warehouseId, newRun)).toBe(true);
  });

  it.each(['start', 'pause'] as const)(
    'detects an orphaned running simulation on %s after heartbeat expires',
    async (command) => {
      const { warehouseId } = await createWarehouse();
      const owner = authenticated();

      await owner.post(path(warehouseId, 'start')).expect(200);
      await waitForTick(warehouseId, 0);
      await owner.post(path(warehouseId, 'pause')).expect(200);

      const paused = await readPaused(warehouseId);

      // Simulate a persisted execution owned by an absent API instance.
      // No Runner is started for this execution.
      const orphaned = {
        ...paused,
        status: 'running' as const,
        executionId: randomUUID(),
        ownerInstanceId: randomUUID(),
      };

      await withWarehouseLock(warehouseId, async (token) => {
        expect(await store.compareAndSet(warehouseId, token, paused, orphaned)).toBe('applied');
        expect(await store.hasActiveHeartbeat(warehouseId, orphaned)).toBe(true);

        await expireHeartbeat(warehouseId);

        expect(await store.hasActiveHeartbeat(warehouseId, orphaned)).toBe(false);
      });

      // The persisted run remains running until a lifecycle command checks it.
      expect(await store.get(warehouseId)).toEqual(orphaned);

      const response = await owner.post(path(warehouseId, command)).expect(409);

      expect(apiErrorSchema.parse(response.body).code).toBe('SIMULATION_INVALID_TRANSITION');

      const interrupted = {
        id: orphaned.id,
        warehouseId,
        status: 'interrupted',
        state: paused.state,
      };

      expect(await store.get(warehouseId)).toEqual(interrupted);

      const otherCommand = command === 'start' ? 'pause' : 'start';
      const repeated = await owner.post(path(warehouseId, otherCommand)).expect(409);

      expect(apiErrorSchema.parse(repeated.body).code).toBe('SIMULATION_INVALID_TRANSITION');
      expect(await store.get(warehouseId)).toEqual(interrupted);

      const stopped = stopSimulationResponseSchema.parse(
        (await owner.post(path(warehouseId, 'stop')).expect(200)).body,
      );

      expect(stopped).toEqual({ warehouseId, status: 'idle' });
      expect(await store.get(warehouseId)).toBeNull();
    },
  );

  it('allows only the owner to reset corrupt simulation state through Stop', async () => {
    const { warehouseId } = await createWarehouse();

    await getTestPrisma().warehouseMember.create({
      data: {
        warehouseId,
        userId: 'observer',
        role: 'OBSERVER',
      },
    });

    const owner = authenticated();
    const observer = authenticated('observer');
    const visitor = authenticated('visitor');
    const guest = request(app.getHttpServer());

    const started = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );

    const running = await waitForTick(warehouseId, 0);

    const redis = new Redis(REDIS_URL!, {
      lazyConnect: true,
      connectTimeout: 2000,
      commandTimeout: 2000,
      retryStrategy: () => null,
    });

    const runKey = `${REDIS_PREFIX}warehouse:${warehouseId}:run`;
    const heartbeatKey = `${REDIS_PREFIX}warehouse:${warehouseId}:heartbeat`;
    const corruptRaw = '{invalid-json';

    try {
      await redis.connect();

      // Corrupt the persisted run under the warehouse lock.
      const heartbeat = await withWarehouseLock(warehouseId, async () => {
        expect(await redis.get(runKey)).not.toBeNull();

        const currentHeartbeat = await redis.get(heartbeatKey);

        expect(currentHeartbeat).not.toBeNull();

        expect(await redis.set(runKey, corruptRaw)).toBe('OK');

        return currentHeartbeat;
      });

      // Start and Pause must reject corrupt state without deleting it.
      for (const command of ['start', 'pause'] as const) {
        const response = await owner.post(path(warehouseId, command)).expect(500);

        const error = apiErrorSchema.parse(response.body);

        expect(error.code).not.toBe('SIMULATION_STATE_CORRUPT');

        expect(await redis.get(runKey)).toBe(corruptRaw);
        expect(await redis.get(heartbeatKey)).toBe(heartbeat);
      }

      // Unauthorized Stop must not reset corrupt state.
      await observer.post(path(warehouseId, 'stop')).expect(403);

      expect(await redis.get(runKey)).toBe(corruptRaw);
      expect(await redis.get(heartbeatKey)).toBe(heartbeat);

      await visitor.post(path(warehouseId, 'stop')).expect(404);

      expect(await redis.get(runKey)).toBe(corruptRaw);
      expect(await redis.get(heartbeatKey)).toBe(heartbeat);

      await guest.post(path(warehouseId, 'stop')).expect(401);

      expect(await redis.get(runKey)).toBe(corruptRaw);
      expect(await redis.get(heartbeatKey)).toBe(heartbeat);

      // Only the owner can reset corrupt state through Stop.
      const stopped = stopSimulationResponseSchema.parse(
        (await owner.post(path(warehouseId, 'stop')).expect(200)).body,
      );

      expect(stopped).toEqual({
        warehouseId,
        status: 'idle',
      });

      expect(await store.get(warehouseId)).toBeNull();
      expect(await redis.get(runKey)).toBeNull();
      expect(await redis.get(heartbeatKey)).toBeNull();

      // The old Runner must not restore the deleted state.
      await wait(TICK_INTERVAL_MS * 3);

      expect(await redis.get(runKey)).toBeNull();
      expect(await redis.get(heartbeatKey)).toBeNull();

      // Start a new simulation after the reset.
      const restarted = startSimulationResponseSchema.parse(
        (await owner.post(path(warehouseId, 'start')).expect(200)).body,
      );

      expect(restarted.runId).not.toBe(started.runId);

      const newRun = await waitForTick(warehouseId, 0);

      expect(newRun.id).toBe(restarted.runId);
      expect(newRun.executionId).not.toBe(running.executionId);
      expect(await store.hasActiveHeartbeat(warehouseId, newRun)).toBe(true);
    } finally {
      redis.disconnect();
    }
  });

  it('deletes an idle warehouse and its map', async () => {
    const { warehouseId } = await createWarehouse();
    const owner = authenticated();

    expect(await store.get(warehouseId)).toBeNull();

    await owner.delete(warehousePath(warehouseId)).expect(204);

    await expectWarehouseDeleted(warehouseId);

    await owner.post(path(warehouseId, 'start')).expect(404);

    expect(await store.get(warehouseId)).toBeNull();
  });

  it.each(['running', 'paused', 'error', 'interrupted'] as const)(
    'rejects deleting a warehouse with a %s simulation until Stop',
    async (status) => {
      const { warehouseId } = await createWarehouse();
      const owner = authenticated();

      await owner.post(path(warehouseId, 'start')).expect(200);

      if (status === 'paused') {
        await owner.post(path(warehouseId, 'pause')).expect(200);
      }

      if (status === 'error' || status === 'interrupted') {
        await withWarehouseLock(warehouseId, async (token) => {
          const running = await readRunning(warehouseId);

          if (status === 'interrupted') {
            await expireHeartbeat(warehouseId);
          }

          const next =
            status === 'error'
              ? {
                  id: running.id,
                  warehouseId,
                  status: 'error' as const,
                  state: running.state,
                  error: {
                    code: 'ENGINE_EXCEPTION',
                    message: 'Test engine error',
                    tick: running.state.tick + 1,
                  },
                }
              : {
                  id: running.id,
                  warehouseId,
                  status: 'interrupted' as const,
                  state: running.state,
                };

          expect(await store.compareAndSet(warehouseId, token, running, next)).toBe('applied');
        });
      }

      const before = await store.get(warehouseId);

      if (before?.status !== status) {
        throw new Error(`Expected ${status} simulation`);
      }

      const rejected = await owner.delete(warehousePath(warehouseId)).expect(409);

      expect(apiErrorSchema.parse(rejected.body)).toMatchObject({
        code: 'WAREHOUSE_SIMULATION_ACTIVE',
        message: 'Stop the simulation before deleting the warehouse',
      });

      await expectWarehousePresent(warehouseId);

      if (before.status === 'running') {
        const after = await readRunning(warehouseId);

        expect(after.id).toBe(before.id);
        expect(after.executionId).toBe(before.executionId);

        await waitForTick(warehouseId, after.state.tick);
      } else {
        expect(await store.get(warehouseId)).toEqual(before);
      }

      await owner.post(path(warehouseId, 'stop')).expect(200);

      expect(await store.get(warehouseId)).toBeNull();

      await owner.delete(warehousePath(warehouseId)).expect(204);

      await expectWarehouseDeleted(warehouseId);

      await owner.post(path(warehouseId, 'start')).expect(404);
    },
  );

  it('does not delete a warehouse with corrupt simulation state until Stop', async () => {
    const { warehouseId } = await createWarehouse();
    const owner = authenticated();

    const redis = createRedisClient();
    const runKey = `${REDIS_PREFIX}warehouse:${warehouseId}:run`;
    const corruptRaw = '{invalid-json';

    try {
      await redis.connect();

      await withWarehouseLock(warehouseId, async () => {
        expect(await redis.set(runKey, corruptRaw)).toBe('OK');
      });

      const rejected = await owner.delete(warehousePath(warehouseId)).expect(500);

      expect(apiErrorSchema.parse(rejected.body).code).not.toBe('SIMULATION_STATE_CORRUPT');

      expect(await redis.get(runKey)).toBe(corruptRaw);

      await expectWarehousePresent(warehouseId);

      await owner.post(path(warehouseId, 'stop')).expect(200);

      expect(await redis.get(runKey)).toBeNull();

      await owner.delete(warehousePath(warehouseId)).expect(204);

      await expectWarehouseDeleted(warehouseId);
    } finally {
      redis.disconnect();
    }
  });

  it.each(['start', 'delete'] as const)(
    'serializes concurrent Start and Delete when %s acquires the lock first',
    async (firstCommand) => {
      const { warehouseId } = await createWarehouse();

      const secondCommand = firstCommand === 'start' ? 'delete' : 'start';

      const gate = holdFirstSimulationRead(warehouseId);

      const acquire = store.tryAcquire.bind(store);

      let contended = false;

      const acquireSpy = vi.spyOn(store, 'tryAcquire').mockImplementation(async (id, token) => {
        const acquired = await acquire(id, token);

        if (id === warehouseId && !acquired) {
          contended = true;
        }

        return acquired;
      });

      const first = sendStartOrDelete(warehouseId, firstCommand);

      let second: ReturnType<typeof sendStartOrDelete> | undefined;

      try {
        await gate.waitUntilEntered();

        second = sendStartOrDelete(warehouseId, secondCommand);

        // Ensure the second request has passed its initial access check
        // and attempted to acquire the Redis lock.
        await vi.waitFor(
          () => {
            expect(contended).toBe(true);
          },
          { timeout: 2_000, interval: 20 },
        );

        gate.release();

        const [firstResponse, secondResponse] = await Promise.all([first, second]);

        if (firstCommand === 'start') {
          expect(firstResponse.status).toBe(200);
          expect(secondResponse.status).toBe(409);

          expect(apiErrorSchema.parse(secondResponse.body).code).toBe(
            'WAREHOUSE_SIMULATION_ACTIVE',
          );

          const started = startSimulationResponseSchema.parse(firstResponse.body);

          const running = await readRunning(warehouseId);

          expect(running.id).toBe(started.runId);

          await expectWarehousePresent(warehouseId);

          await waitForTick(warehouseId, running.state.tick);
        } else {
          expect(firstResponse.status).toBe(204);
          expect(secondResponse.status).toBe(404);

          expect(apiErrorSchema.parse(secondResponse.body).code).toBe('WAREHOUSE_NOT_FOUND');

          await expectWarehouseDeleted(warehouseId);

          await wait(TICK_INTERVAL_MS * 3);

          expect(await store.get(warehouseId)).toBeNull();
        }
      } finally {
        gate.release();

        await Promise.allSettled(second ? [first, second] : [first]);

        acquireSpy.mockRestore();
        gate.restore();
      }
    },
    10_000,
  );

  it('prevents Start from creating a simulation when the Delete Redis lock expires before commit', async () => {
    const { warehouseId } = await createWarehouse();

    const redis = createRedisClient();

    await redis.connect();

    const lockKey = `${REDIS_PREFIX}warehouse:${warehouseId}:lock`;

    const gate = holdFirstSimulationRead(warehouseId);

    const deletion = sendStartOrDelete(warehouseId, 'delete');

    let starting: ReturnType<typeof sendStartOrDelete> | undefined;

    try {
      await gate.waitUntilEntered();

      const originalToken = await redis.get(lockKey);

      expect(originalToken).not.toBeNull();

      // Expire only this test warehouse's Redis lock while Delete
      // still holds the PostgreSQL row lock.
      expect(await redis.pexpire(lockKey, 1)).toBe(1);

      await vi.waitFor(
        async () => {
          expect(await redis.get(lockKey)).toBeNull();
        },
        { timeout: 2_000, interval: 20 },
      );

      starting = sendStartOrDelete(warehouseId, 'start');

      // Start can acquire Redis, but must wait for Delete in PostgreSQL.
      await waitForPostgresLockWait(gate.getBlockerPid());

      const newToken = await redis.get(lockKey);

      expect(newToken).not.toBeNull();
      expect(newToken).not.toBe(originalToken);

      expect(await store.get(warehouseId)).toBeNull();

      gate.release();

      const [deleteResponse, startResponse] = await Promise.all([deletion, starting]);

      expect(deleteResponse.status).toBe(204);
      expect(startResponse.status).toBe(404);

      expect(apiErrorSchema.parse(startResponse.body).code).toBe('WAREHOUSE_NOT_FOUND');

      await expectWarehouseDeleted(warehouseId);

      await wait(TICK_INTERVAL_MS * 3);

      expect(await store.get(warehouseId)).toBeNull();
      expect(await redis.get(lockKey)).toBeNull();
      expect(await redis.get(`${REDIS_PREFIX}warehouse:${warehouseId}:heartbeat`)).toBeNull();
    } finally {
      gate.release();

      await Promise.allSettled(starting ? [deletion, starting] : [deletion]);

      gate.restore();
      redis.disconnect();
    }
  }, 10_000);

  it('allows only the warehouse owner to control the simulation', async () => {
    const { warehouseId } = await createWarehouse();

    await getTestPrisma().warehouseMember.create({
      data: {
        warehouseId,
        userId: 'observer',
        role: 'OBSERVER',
      },
    });

    const observer = authenticated('observer');
    const visitor = authenticated('visitor');
    const owner = authenticated();
    const guest = request(app.getHttpServer());

    for (const command of ['start', 'pause', 'stop'] as const) {
      const forbidden = await observer.post(path(warehouseId, command)).expect(403);

      expect(apiErrorSchema.parse(forbidden.body).code).toBe('FORBIDDEN');

      const absent = await visitor.post(path(ABSENT_ID, command)).expect(404);

      const hidden = await visitor.post(path(warehouseId, command)).expect(404);

      expect(hidden.body).toEqual(absent.body);

      await guest.post(path(warehouseId, command)).expect(401);

      expect(await store.get(warehouseId)).toBeNull();
    }

    await owner.post(path(warehouseId, 'start')).expect(200);
    await owner.post(path(warehouseId, 'pause')).expect(200);

    const paused = await readPaused(warehouseId);

    // Unauthorized commands must not change an existing state

    for (const command of ['start', 'pause', 'stop'] as const) {
      await observer.post(path(warehouseId, command)).expect(403);

      await visitor.post(path(warehouseId, command)).expect(404);

      expect(await store.get(warehouseId)).toEqual(paused);
    }

    await owner.post(path(warehouseId, 'stop')).expect(200);

    expect(await store.get(warehouseId)).toBeNull();
  });

  it('interrupts a running simulation after API restart and natural heartbeat expiration', async () => {
    const { warehouseId } = await createWarehouse();

    const started = startSimulationResponseSchema.parse(
      (await authenticated().post(path(warehouseId, 'start')).expect(200)).body,
    );

    const beforeRestart = await waitForTick(warehouseId, 0);
    expect(await store.hasActiveHeartbeat(warehouseId, beforeRestart)).toBe(true);

    // Close the real Nest application without issuing Stop or Pause.
    // The new application uses the same Redis prefix and database.
    await restartApp();

    const persisted = await readRunning(warehouseId);
    expect(persisted.id).toBe(started.runId);
    expect(persisted.executionId).toBe(beforeRestart.executionId);
    expect(persisted.ownerInstanceId).toBe(beforeRestart.ownerInstanceId);
    expect(persisted.state.tick).toBeGreaterThanOrEqual(beforeRestart.state.tick);

    // Wait for the real TTL, without deleting or modifying the heartbeat.
    await vi.waitFor(
      async () => {
        expect(await store.hasActiveHeartbeat(warehouseId, persisted)).toBe(false);
      },
      { timeout: HEARTBEAT_TTL_MS + 5_000, interval: 100 },
    );

    // Neither the old nor the new Runner may advance the orphaned run.
    expect(await store.get(warehouseId)).toEqual(persisted);

    const owner = authenticated();
    const rejected = await owner.post(path(warehouseId, 'start')).expect(409);
    expect(apiErrorSchema.parse(rejected.body).code).toBe('SIMULATION_INVALID_TRANSITION');

    const interrupted = {
      id: persisted.id,
      warehouseId,
      status: 'interrupted',
      state: persisted.state,
    };

    expect(await store.get(warehouseId)).toEqual(interrupted);

    const rejectedPause = await owner.post(path(warehouseId, 'pause')).expect(409);
    expect(apiErrorSchema.parse(rejectedPause.body).code).toBe('SIMULATION_INVALID_TRANSITION');
    expect(await store.get(warehouseId)).toEqual(interrupted);

    const stopped = stopSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'stop')).expect(200)).body,
    );
    expect(stopped).toEqual({ warehouseId, status: 'idle' });
    expect(await store.get(warehouseId)).toBeNull();

    const restarted = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );
    expect(restarted.runId).not.toBe(started.runId);

    const newRun = await waitForTick(warehouseId, 0);
    expect(newRun.id).toBe(restarted.runId);
    expect(newRun.executionId).not.toBe(persisted.executionId);
    expect(newRun.ownerInstanceId).not.toBe(persisted.ownerInstanceId);
    expect(await store.hasActiveHeartbeat(warehouseId, newRun)).toBe(true);
  }, 40_000);

  it('preserves a paused simulation across API restart and resumes on the new instance', async () => {
    const { warehouseId } = await createWarehouse();
    const owner = authenticated();

    const started = startSimulationResponseSchema.parse(
      (await owner.post(path(warehouseId, 'start')).expect(200)).body,
    );
    const running = await waitForTick(warehouseId, 0);

    await owner.post(path(warehouseId, 'pause')).expect(200);
    const paused = await readPaused(warehouseId);
    expect(paused.id).toBe(started.runId);
    expect(await store.hasActiveHeartbeat(warehouseId, running)).toBe(false);

    await restartApp();

    expect(await store.get(warehouseId)).toEqual(paused);
    await wait(TICK_INTERVAL_MS * 3);
    expect(await store.get(warehouseId)).toEqual(paused);

    const resumed = startSimulationResponseSchema.parse(
      (await authenticated().post(path(warehouseId, 'start')).expect(200)).body,
    );
    expect(resumed.runId).toBe(started.runId);

    const newRun = await waitForTick(warehouseId, paused.state.tick);
    expect(newRun.id).toBe(paused.id);
    expect(newRun.executionId).not.toBe(running.executionId);
    expect(newRun.ownerInstanceId).not.toBe(running.ownerInstanceId);
    expect(newRun.state.config).toEqual(paused.state.config);
    expect(newRun.state.grid).toEqual(paused.state.grid);
    expect(newRun.state.robotConfigs).toEqual(paused.state.robotConfigs);
    expect(await store.hasActiveHeartbeat(warehouseId, newRun)).toBe(true);
  }, 20_000);
});
