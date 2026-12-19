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
        await authenticated().post(path(warehouseId, 'stop')).expect(200);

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
