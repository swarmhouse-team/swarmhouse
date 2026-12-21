import { randomUUID } from 'node:crypto';

import Redis from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSimulation, type SimulationState } from '@robots/simulation';

import type { IdGenerator } from '../../common/application/id-generator';
import type { LoggerPort } from '../../common/application/logger.port';
import type { WarehouseAccess } from '../warehouse/application/warehouse-access';
import type { GetWarehouseMap } from '../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';

import { PauseSimulation, StartSimulation, StopSimulation } from './application/commands';
import type { SimulationExecution } from './application/ports';
import { SimulationLockService } from './application/services';
import type { RunningSimulationRun } from './domain/simulation-run';
import {
  RedisSimulationExecutionEventsPublisher,
  RedisSimulationExecutionEventsSubscriber,
  RedisSimulationStateStore,
  SimulationRedisConnection,
  simulationRedisClientOptions,
  simulationRedisSubscriberClientOptions,
} from './infrastructure/redis';
import { SimulationRunner } from './infrastructure/runner/simulation-runner';

const REDIS_URL = process.env.SIMULATION_TEST_REDIS_URL;
const LOCK_TTL_MS = 10_000;
const HEARTBEAT_TTL_MS = 15_000;
const TICK_INTERVAL_MS = 1_000;
const IO_TIMEOUT_MS = 4_000;
const TEST_TIMEOUT_MS = 15_000;
const WAREHOUSE_ID = 'warehouse-1';
const OTHER_WAREHOUSE_ID = 'warehouse-2';
const ACTOR_USER_ID = 'user-1';
const OWNER_A = 'instance-a';
const OWNER_B = 'instance-b';

const INPUT = { warehouseId: WAREHOUSE_ID, actorUserId: ACTOR_USER_ID };
const ENGINE_CONFIG = { cargoHandlingTicks: 3, maxSearchTicks: 30 };

// Keep a real clock for Redis I/O even when Runner timers are virtual.
const realSetTimeout = globalThis.setTimeout;
const realNow = Date.now;

async function eventually(assertion: () => void | Promise<void>): Promise<void> {
  const deadline = realNow() + IO_TIMEOUT_MS;

  while (true) {
    try {
      await assertion();
      return;
    } catch (error) {
      if (realNow() >= deadline) {
        throw error;
      }
      await new Promise<void>((resolve) => realSetTimeout(resolve, 20));
    }
  }
}

function makeState(): SimulationState {
  const result = createSimulation({
    config: ENGINE_CONFIG,
    grid: { width: 5, height: 5, obstacles: [], stations: [] },
    robotConfigs: [
      {
        id: 'robot-1',
        name: 'Robot 1',
        initialPosition: { x: 0, y: 0 },
        initialDirection: 'RIGHT',
        homePosition: { x: 0, y: 0 },
        homeDirection: 'RIGHT',
      },
    ],
  });

  if (!result.success) {
    throw new Error('Failed to create integration test simulation');
  }

  return result.state;
}

function makeRun(warehouseId = WAREHOUSE_ID): RunningSimulationRun {
  return {
    id: randomUUID(),
    warehouseId,
    status: 'running',
    executionId: randomUUID(),
    ownerInstanceId: OWNER_A,
    state: makeState(),
  };
}

function executionOf(run: RunningSimulationRun): SimulationExecution {
  return {
    warehouseId: run.warehouseId,
    id: run.id,
    executionId: run.executionId,
    ownerInstanceId: run.ownerInstanceId,
  };
}

function makeInstance(prefix: string, ownerInstanceId: string) {
  if (!REDIS_URL) {
    throw new Error('SIMULATION_TEST_REDIS_URL is required');
  }

  const channel = `${prefix.replace(/:+$/, '')}:execution-events`;
  const redis = new Redis(REDIS_URL, simulationRedisClientOptions());
  const subscriberRedis = new Redis(REDIS_URL, simulationRedisSubscriberClientOptions());
  const connection = new SimulationRedisConnection(redis);
  const store = new RedisSimulationStateStore(
    () => connection.getClient(),
    prefix,
    LOCK_TTL_MS,
    HEARTBEAT_TTL_MS,
  );
  const ids = { next: () => randomUUID() } satisfies IdGenerator;
  const logger = {
    debug: vi.fn<LoggerPort['debug']>(),
    info: vi.fn<LoggerPort['info']>(),
    warn: vi.fn<LoggerPort['warn']>(),
    error: vi.fn<LoggerPort['error']>(),
  } satisfies LoggerPort;

  // Authorization and the database are outside the scope of this suite.
  const access = {
    requireOwner: vi.fn<WarehouseAccess['requireOwner']>().mockResolvedValue(undefined),
  };
  const getWarehouseMap = {
    execute: vi
      .fn<GetWarehouseMap['execute']>()
      .mockRejectedValue(new Error('A resumed run must not load a warehouse map')),
  };

  const runner = new SimulationRunner(store, ids, logger, ownerInstanceId, TICK_INTERVAL_MS);
  const lock = new SimulationLockService(store, ids, logger);
  const publisher = new RedisSimulationExecutionEventsPublisher(
    () => connection.getClient(),
    channel,
  );

  // These spies call the real implementations. They distinguish notification
  // delivery / timer cancellation from the next-tick Redis fallback.
  const stopSpy = vi.spyOn(runner, 'stop');
  const acquireSpy = vi.spyOn(store, 'tryAcquire');
  const releaseSpy = vi.spyOn(store, 'release');

  const subscriber = new RedisSimulationExecutionEventsSubscriber(
    subscriberRedis,
    channel,
    runner,
    logger,
    ownerInstanceId,
  );
  const pause = new PauseSimulation(access, store, lock, runner, logger, publisher);
  const stop = new StopSimulation(access, store, lock, runner, logger, publisher);
  const start = new StartSimulation(
    access,
    getWarehouseMap,
    store,
    lock,
    runner,
    ids,
    logger,
    ownerInstanceId,
    ENGINE_CONFIG,
    {
      async withLock<T>(_warehouseId: string, operation: () => Promise<T>): Promise<T> {
        return operation();
      },
    },
  );

  return {
    prefix,
    channel,
    redis,
    subscriberRedis,
    connection,
    store,
    runner,
    publisher,
    subscriber,
    start,
    pause,
    stop,
    getWarehouseMap,
    stopSpy,
    acquireSpy,
    releaseSpy,
  };
}

type Instance = ReturnType<typeof makeInstance>;

async function waitForSubscribers(instance: Instance, count: number): Promise<void> {
  await eventually(async () => {
    expect(await instance.redis.call('PUBSUB', 'NUMSUB', instance.channel)).toEqual([
      instance.channel,
      count,
    ]);
  });
}

async function seedRun(store: RedisSimulationStateStore, run: RunningSimulationRun): Promise<void> {
  const token = randomUUID();
  expect(await store.tryAcquire(run.warehouseId, token)).toBe(true);
  try {
    expect(await store.compareAndSet(run.warehouseId, token, null, run)).toBe('applied');
  } finally {
    expect(await store.release(run.warehouseId, token)).toBe(true);
  }
}

function useRunnerClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
}

async function waitForTickRelease(instance: Instance, count: number): Promise<void> {
  await eventually(() => {
    expect(instance.releaseSpy).toHaveBeenCalledTimes(count);
  });
  // Wait for the real release response before advancing virtual time again.
  const result = instance.releaseSpy.mock.results[count - 1];
  if (!result || result.type !== 'return') {
    throw new Error('Expected asynchronous lock release');
  }
  expect(await result.value).toBe(true);
}

describe.skipIf(!REDIS_URL)('Simulation execution events integration', () => {
  let a: Instance;
  let b: Instance;
  let instances: Instance[] = [];

  beforeEach(async () => {
    instances = [];
    const prefix = `simulation-runtime:test:${randomUUID()}:`;
    a = makeInstance(prefix, OWNER_A);
    instances.push(a);
    b = makeInstance(prefix, OWNER_B);
    instances.push(b);

    await Promise.all([a.connection.getClient(), b.connection.getClient()]);
    a.subscriber.onModuleInit();
    b.subscriber.onModuleInit();
    await waitForSubscribers(a, 2);
  }, TEST_TIMEOUT_MS);

  afterEach(async () => {
    // Cancel Runner timers before closing Redis connections or deleting data.
    for (const instance of instances) {
      instance.runner.onModuleDestroy();
      instance.subscriber.onModuleDestroy();
    }
    vi.useRealTimers();

    try {
      for (const instance of instances) {
        if (instance.redis.status !== 'ready') {
          continue;
        }
        // Finish commands already queued on this connection before cleanup.
        await instance.redis.ping();
        await instance.redis.del(
          `${instance.prefix}warehouse:${WAREHOUSE_ID}:run`,
          `${instance.prefix}warehouse:${WAREHOUSE_ID}:lock`,
          `${instance.prefix}warehouse:${OTHER_WAREHOUSE_ID}:run`,
          `${instance.prefix}warehouse:${OTHER_WAREHOUSE_ID}:lock`,
        );
      }
    } finally {
      for (const instance of instances) {
        instance.connection.onModuleDestroy();
      }
      vi.restoreAllMocks();
    }
  }, TEST_TIMEOUT_MS);

  it(
    'cancels the remote Runner on pause before its next tick',
    async () => {
      const run = makeRun();
      await seedRun(b.store, run);
      useRunnerClock();
      a.runner.start(executionOf(run));

      await expect(b.pause.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: run.id,
        status: 'paused',
      });
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledExactlyOnceWith(executionOf(run));
      });

      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS * 2);
      expect(a.acquireSpy).not.toHaveBeenCalled();
      expect(await a.store.get(WAREHOUSE_ID)).toEqual({
        warehouseId: WAREHOUSE_ID,
        id: run.id,
        status: 'paused',
        state: run.state,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'cancels the remote Runner on stop before its next tick',
    async () => {
      const run = makeRun();
      await seedRun(b.store, run);
      useRunnerClock();
      a.runner.start(executionOf(run));

      await expect(b.stop.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledExactlyOnceWith(executionOf(run));
      });

      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS * 2);
      expect(a.acquireSpy).not.toHaveBeenCalled();
      expect(await a.store.get(WAREHOUSE_ID)).toBeNull();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'does not cancel a resumed execution when an old notification arrives',
    async () => {
      const run = makeRun();
      await seedRun(b.store, run);
      useRunnerClock();
      a.runner.start(executionOf(run));
      await b.pause.execute(INPUT);
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledExactlyOnceWith(executionOf(run));
      });

      await expect(a.start.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: run.id,
        status: 'running',
      });
      const resumed = await a.store.get(WAREHOUSE_ID);
      if (!resumed || resumed.status !== 'running') {
        throw new Error('Expected resumed run');
      }
      expect(resumed.executionId).not.toBe(run.executionId);
      expect(resumed.ownerInstanceId).toBe(OWNER_A);
      expect(resumed.state).toEqual(run.state);
      expect(a.getWarehouseMap.execute).not.toHaveBeenCalled();
      a.acquireSpy.mockClear();
      a.releaseSpy.mockClear();

      await b.publisher.publishStopped(executionOf(run));
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledTimes(2);
        expect(a.stopSpy).toHaveBeenLastCalledWith(executionOf(run));
      });

      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS);
      await waitForTickRelease(a, 1);
      expect(a.acquireSpy).toHaveBeenCalledTimes(1);
      expect(await b.store.get(WAREHOUSE_ID)).toMatchObject({
        id: run.id,
        status: 'running',
        executionId: resumed.executionId,
        ownerInstanceId: OWNER_A,
        state: { tick: run.state.tick + 1 },
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'stops through the Redis state fallback when the notification is missed',
    async () => {
      const run = makeRun();
      await seedRun(b.store, run);
      a.subscriber.onModuleDestroy();
      await waitForSubscribers(b, 1);
      useRunnerClock();
      a.runner.start(executionOf(run));

      await b.pause.execute(INPUT);
      expect(a.stopSpy).not.toHaveBeenCalled();
      expect(a.acquireSpy).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS);
      await waitForTickRelease(a, 1);
      expect(a.acquireSpy).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS * 2);
      expect(a.acquireSpy).toHaveBeenCalledTimes(1);
      expect(await b.store.get(WAREHOUSE_ID)).toMatchObject({
        status: 'paused',
        state: run.state,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'does not cancel another warehouse on the same Runner',
    async () => {
      const first = makeRun();
      const second = makeRun(OTHER_WAREHOUSE_ID);
      await seedRun(b.store, first);
      await seedRun(b.store, second);
      useRunnerClock();
      a.runner.start(executionOf(first));
      a.runner.start(executionOf(second));

      await b.stop.execute(INPUT);
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledExactlyOnceWith(executionOf(first));
      });
      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS);
      await waitForTickRelease(a, 1);
      expect(a.acquireSpy).toHaveBeenCalledExactlyOnceWith(OTHER_WAREHOUSE_ID, expect.any(String));
      expect(await b.store.get(WAREHOUSE_ID)).toBeNull();
      expect(await b.store.get(OTHER_WAREHOUSE_ID)).toMatchObject({
        id: second.id,
        status: 'running',
        state: { tick: second.state.tick + 1 },
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'handles duplicate notifications without restarting a cancelled execution',
    async () => {
      const run = makeRun();
      await seedRun(b.store, run);
      useRunnerClock();
      a.runner.start(executionOf(run));
      await b.stop.execute(INPUT);
      await b.publisher.publishStopped(executionOf(run));
      await b.publisher.publishStopped(executionOf(run));

      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledTimes(3);
      });
      for (const [execution] of a.stopSpy.mock.calls) {
        expect(execution).toEqual(executionOf(run));
      }
      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS * 2);
      expect(a.acquireSpy).not.toHaveBeenCalled();
      expect(await b.store.get(WAREHOUSE_ID)).toBeNull();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'restores subscription after reconnecting and receives a subsequent stop',
    async () => {
      const readyAgain = vi.fn();
      a.subscriberRedis.once('ready', readyAgain);
      // Disconnect only this subscriber, keeping its automatic reconnect enabled.
      // No Redis server shutdown or unrelated client interruption.
      a.subscriberRedis.disconnect(true);
      await eventually(() => {
        expect(readyAgain).toHaveBeenCalledTimes(1);
      });
      await waitForSubscribers(a, 2);

      const run = makeRun();
      await seedRun(b.store, run);
      useRunnerClock();
      a.runner.start(executionOf(run));
      await b.stop.execute(INPUT);
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledExactlyOnceWith(executionOf(run));
      });
      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS * 2);
      expect(a.acquireSpy).not.toHaveBeenCalled();
      expect(await b.store.get(WAREHOUSE_ID)).toBeNull();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'isolates environments with different key prefixes even for identical execution identities',
    async () => {
      const isolated = makeInstance(`simulation-runtime:test:${randomUUID()}:`, OWNER_A);
      instances.push(isolated);
      await isolated.connection.getClient();
      isolated.subscriber.onModuleInit();
      await waitForSubscribers(isolated, 1);
      await waitForSubscribers(a, 2);

      const run = makeRun();
      await seedRun(b.store, run);
      await seedRun(isolated.store, run);
      isolated.acquireSpy.mockClear();
      isolated.releaseSpy.mockClear();
      useRunnerClock();
      a.runner.start(executionOf(run));
      isolated.runner.start(executionOf(run));

      await b.stop.execute(INPUT);
      await eventually(() => {
        expect(a.stopSpy).toHaveBeenCalledExactlyOnceWith(executionOf(run));
      });
      await vi.advanceTimersByTimeAsync(TICK_INTERVAL_MS);
      await waitForTickRelease(isolated, 1);
      expect(a.acquireSpy).not.toHaveBeenCalled();
      expect(isolated.stopSpy).not.toHaveBeenCalled();
      expect(await b.store.get(WAREHOUSE_ID)).toBeNull();
      expect(await isolated.store.get(WAREHOUSE_ID)).toMatchObject({
        id: run.id,
        status: 'running',
        state: { tick: run.state.tick + 1 },
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'removes the subscription and closes the client when destroyed',
    async () => {
      a.subscriber.onModuleDestroy();
      a.subscriber.onModuleDestroy();
      await waitForSubscribers(b, 1);
      await eventually(() => {
        expect(a.subscriberRedis.status).toBe('end');
      });
      expect(await b.redis.call('PUBSUB', 'NUMSUB', b.channel)).toEqual([b.channel, 1]);
      expect(a.redis.status).toBe('ready');
      expect(b.subscriberRedis.status).toBe('ready');
    },
    TEST_TIMEOUT_MS,
  );
});
