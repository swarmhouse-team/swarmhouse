import { randomUUID } from 'node:crypto';

import Redis from 'ioredis';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSimulation, step, type SimulationState } from '@robots/simulation';

import { SimulationStateCorruptError } from '../../../application/errors/simulation-state-corrupt.error';

import type {
  ErrorSimulationRun,
  PausedSimulationRun,
  RunningSimulationRun,
} from '../../../domain/simulation-run';

import { simulationRedisClientOptions } from '../connection/redis-client.options';
import { RedisSimulationStateStore } from './redis-simulation-state.store';

const REDIS_URL = process.env.SIMULATION_TEST_REDIS_URL;
const LOCK_TTL_MS = 10_000;
const HEARTBEAT_TTL_MS = 15_000;
const WAREHOUSE_ID = 'warehouse-1';
const OTHER_WAREHOUSE_ID = 'warehouse-2';

const TOKEN_A = 'token-a';
const TOKEN_B = 'token-b';

function makeState(): SimulationState {
  const result = createSimulation({
    config: {
      cargoHandlingTicks: 3,
      maxSearchTicks: 30,
    },
    grid: {
      width: 5,
      height: 5,
      obstacles: [],
      stations: [],
    },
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
    throw new Error('Failed to create test simulation');
  }

  return result.state;
}

function makeRunningRun(overrides: Partial<RunningSimulationRun> = {}): RunningSimulationRun {
  return {
    id: 'run-1',
    warehouseId: WAREHOUSE_ID,
    status: 'running',
    executionId: 'execution-1',
    ownerInstanceId: 'instance-a',
    state: makeState(),
    ...overrides,
  };
}

function makePausedRun(run: RunningSimulationRun): PausedSimulationRun {
  return {
    id: run.id,
    warehouseId: run.warehouseId,
    status: 'paused',
    state: run.state,
  };
}

function makeErrorRun(run: RunningSimulationRun): ErrorSimulationRun {
  return {
    id: run.id,
    warehouseId: run.warehouseId,
    status: 'error',
    state: run.state,
    error: {
      code: 'ROBOT_COLLISION',
      message: 'Robot collision detected',
      tick: run.state.tick + 1,
    },
  };
}

describe.skipIf(!REDIS_URL)('RedisSimulationStateStore', () => {
  let redisA: Redis;
  let redisB: Redis;

  let storeA: RedisSimulationStateStore;
  let storeB: RedisSimulationStateStore;

  let prefix: string;

  function runKey(warehouseId = WAREHOUSE_ID): string {
    return `${prefix}warehouse:${warehouseId}:run`;
  }

  function lockKey(warehouseId = WAREHOUSE_ID): string {
    return `${prefix}warehouse:${warehouseId}:lock`;
  }
  function heartbeatKey(warehouseId = WAREHOUSE_ID): string {
    return `${prefix}warehouse:${warehouseId}:heartbeat`;
  }

  async function seedRunningRun(run = makeRunningRun()): Promise<RunningSimulationRun> {
    expect(await storeA.tryAcquire(run.warehouseId, TOKEN_A)).toBe(true);

    try {
      expect(await storeA.compareAndSet(run.warehouseId, TOKEN_A, null, run)).toBe('applied');
    } finally {
      await storeA.release(run.warehouseId, TOKEN_A);
    }

    return run;
  }

  async function expireLock(): Promise<void> {
    await redisA.pexpire(lockKey(), 1);

    await expect
      .poll(() => redisA.get(lockKey()), {
        timeout: 2_000,
        interval: 20,
      })
      .toBeNull();
  }

  beforeAll(async () => {
    if (!REDIS_URL) {
      throw new Error('SIMULATION_TEST_REDIS_URL is required');
    }

    redisA = new Redis(REDIS_URL, simulationRedisClientOptions());

    redisB = new Redis(REDIS_URL, simulationRedisClientOptions());

    await Promise.all([redisA.connect(), redisB.connect()]);
  });

  beforeEach(() => {
    prefix = `simulation-runtime:test:${randomUUID()}:`;

    storeA = new RedisSimulationStateStore(
      async () => redisA,
      prefix,
      LOCK_TTL_MS,
      HEARTBEAT_TTL_MS,
    );

    storeB = new RedisSimulationStateStore(
      async () => redisB,
      prefix,
      LOCK_TTL_MS,
      HEARTBEAT_TTL_MS,
    );
  });

  afterEach(async () => {
    await redisA.del(
      runKey(),
      lockKey(),
      heartbeatKey(),
      runKey(OTHER_WAREHOUSE_ID),
      lockKey(OTHER_WAREHOUSE_ID),
      heartbeatKey(OTHER_WAREHOUSE_ID),
    );
  });

  afterAll(() => {
    redisA?.disconnect();
    redisB?.disconnect();
  });

  describe('get', () => {
    it('returns null when simulation does not exist', async () => {
      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
    });

    it('reads a simulation created by another instance', async () => {
      const run = await seedRunningRun();

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(run);
    });

    it('preserves the idle robot status', async () => {
      const run = await seedRunningRun();

      const restored = await storeB.get(WAREHOUSE_ID);

      expect(restored).toEqual(run);
      expect(restored?.state.robots[0]?.status).toBe('idle');
    });

    it('rejects corrupted JSON', async () => {
      await redisA.set(runKey(), '{invalid-json');

      await expect(storeA.get(WAREHOUSE_ID)).rejects.toThrow(SimulationStateCorruptError);
    });

    it('rejects invalid simulation run structure', async () => {
      await redisA.set(
        runKey(),
        JSON.stringify({
          id: 'run-1',
          status: 'running',
        }),
      );

      await expect(storeA.get(WAREHOUSE_ID)).rejects.toThrow(SimulationStateCorruptError);
    });

    it('rejects invalid nested simulation state', async () => {
      const run = makeRunningRun();

      await redisA.set(
        runKey(),
        JSON.stringify({
          ...run,
          state: {
            ...run.state,
            tick: -1,
          },
        }),
      );

      await expect(storeA.get(WAREHOUSE_ID)).rejects.toThrow(SimulationStateCorruptError);
    });

    it('rejects warehouse ID mismatch', async () => {
      const run = makeRunningRun({
        warehouseId: OTHER_WAREHOUSE_ID,
      });

      await redisA.set(runKey(), JSON.stringify(run));

      await expect(storeA.get(WAREHOUSE_ID)).rejects.toThrow(SimulationStateCorruptError);
    });
  });

  describe('tryAcquire', () => {
    it('acquires an available lock', async () => {
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);

      expect(await redisA.get(lockKey())).toBe(TOKEN_A);
    });

    it('sets the configured lock TTL', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      const ttl = await redisA.pttl(lockKey());

      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(LOCK_TTL_MS);
    });

    it('rejects another instance while lock is held', async () => {
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);

      expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(false);

      expect(await redisB.get(lockKey())).toBe(TOKEN_A);
    });

    it('does not allow reacquiring the same lock token', async () => {
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);

      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(false);
    });

    it('allows exactly one concurrent acquisition', async () => {
      const results = await Promise.all([
        storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A),
        storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it('allows independent locks for different warehouses', async () => {
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);

      expect(await storeB.tryAcquire(OTHER_WAREHOUSE_ID, TOKEN_B)).toBe(true);
    });

    it('allows acquisition after TTL expiration', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await expireLock();

      expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);

      expect(await redisA.get(lockKey())).toBe(TOKEN_B);
    });
  });

  describe('release', () => {
    it('releases a lock owned by the operation', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeA.release(WAREHOUSE_ID, TOKEN_A)).toBe(true);

      expect(await redisA.get(lockKey())).toBeNull();
    });

    it('returns false when lock does not exist', async () => {
      expect(await storeA.release(WAREHOUSE_ID, TOKEN_A)).toBe(false);
    });

    it('does not release another operation lock', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeB.release(WAREHOUSE_ID, TOKEN_B)).toBe(false);

      expect(await redisA.get(lockKey())).toBe(TOKEN_A);
    });

    it('allows acquisition after release', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);
      await storeA.release(WAREHOUSE_ID, TOKEN_A);

      expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
    });

    it('does not release a replacement lock after expiration', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await expireLock();

      await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B);

      expect(await storeA.release(WAREHOUSE_ID, TOKEN_A)).toBe(false);

      expect(await redisB.get(lockKey())).toBe(TOKEN_B);
    });
  });

  describe('hasActiveHeartbeat', () => {
    it('recognizes an active heartbeat without renewing it', async () => {
      const running = await seedRunningRun();

      await redisA.pexpire(heartbeatKey(), 5_000);

      expect(await storeB.hasActiveHeartbeat(WAREHOUSE_ID, running)).toBe(true);

      const ttl = await redisB.pttl(heartbeatKey());

      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(5_000);
    });

    it('returns false when heartbeat has expired', async () => {
      const running = await seedRunningRun();

      await redisA.pexpire(heartbeatKey(), 1);

      await expect
        .poll(() => redisA.get(heartbeatKey()), {
          timeout: 2_000,
          interval: 20,
        })
        .toBeNull();

      expect(await storeB.hasActiveHeartbeat(WAREHOUSE_ID, running)).toBe(false);

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(running);
    });

    it('returns false when execution identity does not match', async () => {
      const running = await seedRunningRun();

      expect(
        await storeB.hasActiveHeartbeat(WAREHOUSE_ID, {
          ...running,
          executionId: 'another-execution',
        }),
      ).toBe(false);
    });

    it('returns false when heartbeat is malformed', async () => {
      const running = await seedRunningRun();

      await redisA.set(heartbeatKey(), '{invalid-json', 'PX', HEARTBEAT_TTL_MS);

      expect(await storeB.hasActiveHeartbeat(WAREHOUSE_ID, running)).toBe(false);
    });
  });

  describe('compareAndSet', () => {
    it('creates a simulation and its heartbeat when expected state is null', async () => {
      const run = makeRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, null, run)).toBe('applied');

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(run);

      const heartbeat = await redisB.get(heartbeatKey());

      expect(JSON.parse(heartbeat ?? 'null')).toEqual({
        id: run.id,
        status: 'running',
        executionId: run.executionId,
        ownerInstanceId: run.ownerInstanceId,
      });

      const ttl = await redisB.pttl(heartbeatKey());

      expect(ttl).toBeGreaterThan(HEARTBEAT_TTL_MS - 2_000);
      expect(ttl).toBeLessThanOrEqual(HEARTBEAT_TTL_MS);

      expect(await redisB.pttl(runKey())).toBe(-1);
    });

    it('stores simulation state without TTL', async () => {
      await seedRunningRun();

      expect(await redisA.pttl(runKey())).toBe(-1);
    });

    it('rejects creation when simulation already exists', async () => {
      const original = await seedRunningRun();

      const replacement = makeRunningRun({
        id: 'run-2',
      });

      await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, null, replacement)).toBe('conflict');

      expect(await storeA.get(WAREHOUSE_ID)).toEqual(original);
    });

    it('rejects updates without a lock', async () => {
      const run = makeRunningRun();

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, null, run)).toBe('lock-lost');

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
    });

    it('rejects updates using another operation token', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, null, makeRunningRun())).toBe(
        'lock-lost',
      );

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
    });

    it('rejects updates when expected run does not exist', async () => {
      const run = makeRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, run)).toBe('conflict');
    });

    it('rejects unexpected run ID', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(
        await storeA.compareAndSet(
          WAREHOUSE_ID,
          TOKEN_A,
          {
            ...run,
            id: 'old-run',
          },
          run,
        ),
      ).toBe('conflict');
    });

    it('rejects unexpected status', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(
        await storeA.compareAndSet(
          WAREHOUSE_ID,
          TOKEN_A,
          {
            id: run.id,
            status: 'paused',
          },
          run,
        ),
      ).toBe('conflict');
    });

    it('rejects outdated execution ID', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(
        await storeA.compareAndSet(
          WAREHOUSE_ID,
          TOKEN_A,
          {
            ...run,
            executionId: 'old-execution',
          },
          run,
        ),
      ).toBe('conflict');
    });

    it('rejects unexpected owner instance ID', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(
        await storeA.compareAndSet(
          WAREHOUSE_ID,
          TOKEN_A,
          {
            ...run,
            ownerInstanceId: 'old-instance',
          },
          run,
        ),
      ).toBe('conflict');
    });

    it('rejects next state belonging to another warehouse', async () => {
      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      const run = makeRunningRun({
        warehouseId: OTHER_WAREHOUSE_ID,
      });

      await expect(storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, null, run)).rejects.toThrow(
        'Simulation warehouse ID mismatch',
      );

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
    });

    it('updates state and renews heartbeat after a successful engine step', async () => {
      const run = await seedRunningRun();

      const result = step(run.state);

      if (!result.success) {
        throw new Error('Simulation step failed');
      }

      const next: RunningSimulationRun = {
        ...run,
        state: result.state,
      };

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.pexpire(heartbeatKey(), 5_000);

      expect(await redisA.pttl(heartbeatKey())).toBeLessThanOrEqual(5_000);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, next)).toBe('applied');

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(next);
      expect(next.state.tick).toBe(run.state.tick + 1);

      const ttl = await redisB.pttl(heartbeatKey());

      expect(ttl).toBeGreaterThan(HEARTBEAT_TTL_MS - 2_000);
      expect(ttl).toBeLessThanOrEqual(HEARTBEAT_TTL_MS);
    });
    it('does not renew heartbeat when the tick is unchanged', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.pexpire(heartbeatKey(), 5_000);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, run)).toBe('applied');

      const ttl = await redisB.pttl(heartbeatKey());

      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(5_000);

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(run);
    });
    it('rejects a tick when the heartbeat has expired', async () => {
      const run = await seedRunningRun();

      const result = step(run.state);

      if (!result.success) {
        throw new Error('Simulation step failed');
      }

      const next: RunningSimulationRun = {
        ...run,
        state: result.state,
      };

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.pexpire(heartbeatKey(), 1);

      await expect
        .poll(() => redisA.get(heartbeatKey()), {
          timeout: 2_000,
          interval: 20,
        })
        .toBeNull();

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, next)).toBe('conflict');

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(run);
      expect(await redisB.get(heartbeatKey())).toBeNull();
    });
    it('rejects a tick when heartbeat execution identity does not match', async () => {
      const run = await seedRunningRun();

      const result = step(run.state);

      if (!result.success) {
        throw new Error('Simulation step failed');
      }

      const next: RunningSimulationRun = {
        ...run,
        state: result.state,
      };

      const foreignHeartbeat = JSON.stringify({
        id: run.id,
        status: 'running',
        executionId: 'another-execution',
        ownerInstanceId: run.ownerInstanceId,
      });

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.set(heartbeatKey(), foreignHeartbeat, 'PX', 5_000);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, next)).toBe('conflict');

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(run);
      expect(await redisB.get(heartbeatKey())).toBe(foreignHeartbeat);
      expect(await redisB.pttl(heartbeatKey())).toBeGreaterThan(0);
      expect(await redisB.pttl(heartbeatKey())).toBeLessThanOrEqual(5_000);
    });
    it('rejects interruption when heartbeat is alive', async () => {
      const running = await seedRunningRun();

      const interrupted = {
        ...makePausedRun(running),
        status: 'interrupted' as const,
      };

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      const heartbeat = await redisA.get(heartbeatKey());

      expect(heartbeat).not.toBeNull();

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, interrupted)).toBe(
        'conflict',
      );

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(running);
      expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
    });
    it('interrupts a running simulation when heartbeat has expired', async () => {
      const running = await seedRunningRun();

      const interrupted = {
        ...makePausedRun(running),
        status: 'interrupted' as const,
      };

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.pexpire(heartbeatKey(), 1);

      await expect
        .poll(() => redisA.get(heartbeatKey()), {
          timeout: 2_000,
          interval: 20,
        })
        .toBeNull();

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, interrupted)).toBe(
        'applied',
      );

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(interrupted);
      expect(await redisB.get(heartbeatKey())).toBeNull();
      expect(await redisB.pttl(runKey())).toBe(-1);
    });
    it('interrupts a running simulation when heartbeat identity does not match', async () => {
      const running = await seedRunningRun();

      const interrupted = {
        ...makePausedRun(running),
        status: 'interrupted' as const,
      };

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.set(
        heartbeatKey(),
        JSON.stringify({
          id: running.id,
          status: 'running',
          executionId: 'another-execution',
          ownerInstanceId: running.ownerInstanceId,
        }),
        'PX',
        HEARTBEAT_TTL_MS,
      );

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, interrupted)).toBe(
        'applied',
      );

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(interrupted);
      expect(await redisB.get(heartbeatKey())).toBeNull();
    });
    it.each(['{invalid-json', '123', 'null'])(
      'treats malformed heartbeat %s as invalid',
      async (raw) => {
        const running = await seedRunningRun();

        const result = step(running.state);

        if (!result.success) {
          throw new Error('Simulation step failed');
        }

        const next: RunningSimulationRun = {
          ...running,
          state: result.state,
        };

        const interrupted = {
          ...makePausedRun(running),
          status: 'interrupted' as const,
        };

        await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

        await redisA.set(heartbeatKey(), raw, 'PX', HEARTBEAT_TTL_MS);

        expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, next)).toBe('conflict');

        expect(await storeB.get(WAREHOUSE_ID)).toEqual(running);
        expect(await redisB.get(heartbeatKey())).toBe(raw);

        expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, interrupted)).toBe(
          'applied',
        );

        expect(await storeB.get(WAREHOUSE_ID)).toEqual(interrupted);
        expect(await redisB.get(heartbeatKey())).toBeNull();
      },
    );
    it('deletes a running simulation', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, null)).toBe('applied');

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
      expect(await redisB.get(heartbeatKey())).toBeNull();
    });

    it('does not overwrite state after losing lock', async () => {
      const original = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      const stale: RunningSimulationRun = {
        ...original,
        state: {
          ...original.state,
          tick: 1,
        },
      };

      await expireLock();

      await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B);

      const newer: RunningSimulationRun = {
        ...original,
        state: {
          ...original.state,
          tick: 2,
        },
      };

      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, original, newer)).toBe('applied');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, original, stale)).toBe('lock-lost');

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(newer);
    });

    it('does not recreate stopped simulation using expired lock', async () => {
      const run = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await expireLock();

      await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, run, null)).toBe('applied');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, run)).toBe('lock-lost');

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
    });
  });

  describe('simulation lifecycle persistence', () => {
    it('preserves state when simulation is paused', async () => {
      const running = await seedRunningRun();

      const paused = makePausedRun(running);

      await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, running, paused)).toBe('applied');

      await storeB.release(WAREHOUSE_ID, TOKEN_B);

      expect(await storeA.get(WAREHOUSE_ID)).toEqual(paused);
      expect(await redisA.pttl(runKey())).toBe(-1);
      expect(await redisA.get(lockKey())).toBeNull();
      expect(await redisA.get(heartbeatKey())).toBeNull();
    });

    it.each(['expired', 'foreign'] as const)(
      'rejects pause CAS when the heartbeat becomes %s after the initial check',
      async (kind) => {
        const running = await seedRunningRun();
        const paused = makePausedRun(running);

        expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
        expect(await storeB.hasActiveHeartbeat(WAREHOUSE_ID, running)).toBe(true);

        if (kind === 'expired') {
          expect(await redisA.pexpire(heartbeatKey(), 1)).toBe(1);

          await expect
            .poll(() => redisA.get(heartbeatKey()), {
              timeout: 2_000,
              interval: 20,
            })
            .toBeNull();
        } else {
          await redisA.set(
            heartbeatKey(),
            JSON.stringify({
              id: running.id,
              status: 'running',
              executionId: 'foreign-execution',
              ownerInstanceId: running.ownerInstanceId,
            }),
            'PX',
            HEARTBEAT_TTL_MS,
          );
        }

        const heartbeatBefore = await redisA.get(heartbeatKey());

        expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, running, paused)).toBe('conflict');
        expect(await storeA.get(WAREHOUSE_ID)).toEqual(running);
        expect(await redisA.get(heartbeatKey())).toBe(heartbeatBefore);
        expect(await storeB.release(WAREHOUSE_ID, TOKEN_B)).toBe(true);
      },
    );

    it('still allows Stop to delete a run with an expired heartbeat', async () => {
      const running = await seedRunningRun();

      expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
      expect(await storeB.hasActiveHeartbeat(WAREHOUSE_ID, running)).toBe(true);
      expect(await redisA.pexpire(heartbeatKey(), 1)).toBe(1);

      await expect
        .poll(() => redisA.get(heartbeatKey()), {
          timeout: 2_000,
          interval: 20,
        })
        .toBeNull();

      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, running, null)).toBe('applied');
      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
      expect(await redisA.get(heartbeatKey())).toBeNull();
      expect(await storeB.release(WAREHOUSE_ID, TOKEN_B)).toBe(true);
    });

    it('preserves paused simulation after lock expiration', async () => {
      const running = await seedRunningRun();

      const paused = makePausedRun(running);

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, paused)).toBe('applied');

      await expireLock();

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(paused);
      expect(await redisB.pttl(runKey())).toBe(-1);
    });

    it('resumes simulation on another backend instance', async () => {
      const running = await seedRunningRun();

      const paused = makePausedRun(running);

      await storeA.tryAcquire(WAREHOUSE_ID, 'pause-token');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, 'pause-token', running, paused)).toBe(
        'applied',
      );

      await storeA.release(WAREHOUSE_ID, 'pause-token');

      const resumed: RunningSimulationRun = {
        ...paused,
        status: 'running',
        executionId: 'execution-2',
        ownerInstanceId: 'instance-b',
      };

      await storeB.tryAcquire(WAREHOUSE_ID, 'resume-token');

      expect(await storeB.compareAndSet(WAREHOUSE_ID, 'resume-token', paused, resumed)).toBe(
        'applied',
      );

      await storeB.release(WAREHOUSE_ID, 'resume-token');

      const restored = await storeA.get(WAREHOUSE_ID);

      expect(restored).toEqual(resumed);
      expect(restored?.id).toBe(running.id);
      expect(restored?.state).toEqual(running.state);
    });

    it('rejects old runner after pause and resume', async () => {
      const running = await seedRunningRun();

      const paused = makePausedRun(running);

      await storeA.tryAcquire(WAREHOUSE_ID, 'pause-token');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, 'pause-token', running, paused)).toBe(
        'applied',
      );

      await storeA.release(WAREHOUSE_ID, 'pause-token');

      const resumed: RunningSimulationRun = {
        ...paused,
        status: 'running',
        executionId: 'execution-2',
        ownerInstanceId: 'instance-a',
      };

      await storeA.tryAcquire(WAREHOUSE_ID, 'resume-token');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, 'resume-token', paused, resumed)).toBe(
        'applied',
      );

      await storeA.release(WAREHOUSE_ID, 'resume-token');

      await storeA.tryAcquire(WAREHOUSE_ID, 'old-runner-token');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, 'old-runner-token', running, running)).toBe(
        'conflict',
      );

      expect(await storeA.get(WAREHOUSE_ID)).toEqual(resumed);
    });

    it('stops a paused simulation', async () => {
      const running = await seedRunningRun();

      const paused = makePausedRun(running);

      await storeA.tryAcquire(WAREHOUSE_ID, 'pause-token');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, 'pause-token', running, paused)).toBe(
        'applied',
      );

      await storeA.release(WAREHOUSE_ID, 'pause-token');

      await storeB.tryAcquire(WAREHOUSE_ID, 'stop-token');

      expect(await storeB.compareAndSet(WAREHOUSE_ID, 'stop-token', paused, null)).toBe('applied');

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
    });

    it('allows new simulation after stop', async () => {
      const original = await seedRunningRun();

      await storeA.tryAcquire(WAREHOUSE_ID, 'stop-token');

      expect(await storeA.compareAndSet(WAREHOUSE_ID, 'stop-token', original, null)).toBe(
        'applied',
      );

      await storeA.release(WAREHOUSE_ID, 'stop-token');

      const replacement = makeRunningRun({
        id: 'run-2',
        executionId: 'execution-2',
      });

      await storeB.tryAcquire(WAREHOUSE_ID, 'start-token');

      expect(await storeB.compareAndSet(WAREHOUSE_ID, 'start-token', null, replacement)).toBe(
        'applied',
      );

      expect(await storeA.get(WAREHOUSE_ID)).toEqual(replacement);
    });
  });
  describe('error lifecycle persistence', () => {
    async function seedErrorRun(running = makeRunningRun()): Promise<ErrorSimulationRun> {
      await seedRunningRun(running);

      const failed = makeErrorRun(running);
      const token = 'error-token';

      expect(await storeA.tryAcquire(WAREHOUSE_ID, token)).toBe(true);

      try {
        expect(await storeA.compareAndSet(WAREHOUSE_ID, token, running, failed)).toBe('applied');
      } finally {
        await storeA.release(WAREHOUSE_ID, token);
      }

      return failed;
    }

    it('persists error details and preserves the last valid state', async () => {
      const initialState = makeState();
      const result = step(initialState);

      if (!result.success) {
        throw new Error('Failed to advance test simulation');
      }

      const running = makeRunningRun({
        state: result.state,
      });

      const failed = await seedErrorRun(running);

      const restored = await storeB.get(WAREHOUSE_ID);

      expect(restored).toEqual(failed);
      expect(restored?.status).toBe('error');
      expect(restored?.state).toEqual(running.state);
      expect(restored?.state.tick).toBe(1);
      expect(failed.error.tick).toBe(2);

      expect(restored).not.toHaveProperty('executionId');
      expect(restored).not.toHaveProperty('ownerInstanceId');

      expect(await redisB.pttl(runKey())).toBe(-1);
      expect(await redisB.get(lockKey())).toBeNull();
      expect(await redisB.get(heartbeatKey())).toBeNull();
    });

    it('rejects transition to error when heartbeat has expired', async () => {
      const running = await seedRunningRun();

      const failed = makeErrorRun(running);

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      await redisA.pexpire(heartbeatKey(), 1);

      await expect
        .poll(() => redisA.get(heartbeatKey()), {
          timeout: 2_000,
          interval: 20,
        })
        .toBeNull();

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, running, failed)).toBe('conflict');

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(running);
      expect(await redisB.get(heartbeatKey())).toBeNull();
    });

    it('rejects an old runner after transition to error', async () => {
      const running = makeRunningRun();
      const failed = await seedErrorRun(running);

      const token = 'old-runner-token';

      expect(await storeB.tryAcquire(WAREHOUSE_ID, token)).toBe(true);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, token, running, running)).toBe('conflict');

      expect(await storeA.get(WAREHOUSE_ID)).toEqual(failed);
    });

    it('deletes a simulation in error state', async () => {
      const failed = await seedErrorRun();

      const token = 'stop-token';

      expect(await storeB.tryAcquire(WAREHOUSE_ID, token)).toBe(true);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, token, failed, null)).toBe('applied');

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();
      expect(await redisA.exists(runKey())).toBe(0);
    });

    it('allows a new simulation after stopping a failed run', async () => {
      const failed = await seedErrorRun();

      const stopToken = 'stop-token';

      expect(await storeA.tryAcquire(WAREHOUSE_ID, stopToken)).toBe(true);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, stopToken, failed, null)).toBe('applied');

      await storeA.release(WAREHOUSE_ID, stopToken);

      const replacement = makeRunningRun({
        id: 'run-2',
        executionId: 'execution-2',
        ownerInstanceId: 'instance-b',
      });

      const startToken = 'start-token';

      expect(await storeB.tryAcquire(WAREHOUSE_ID, startToken)).toBe(true);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, startToken, null, replacement)).toBe(
        'applied',
      );

      const restored = await storeA.get(WAREHOUSE_ID);

      expect(restored).toEqual(replacement);
      expect(restored?.state.tick).toBe(0);
      expect(restored).not.toHaveProperty('error');
    });

    it('does not overwrite a new run with an error from an expired execution', async () => {
      const original = await seedRunningRun();
      const failed = makeErrorRun(original);

      const oldToken = 'old-runner-token';

      expect(await storeA.tryAcquire(WAREHOUSE_ID, oldToken)).toBe(true);

      await expireLock();

      const stopToken = 'stop-token';

      expect(await storeB.tryAcquire(WAREHOUSE_ID, stopToken)).toBe(true);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, stopToken, original, null)).toBe('applied');

      await storeB.release(WAREHOUSE_ID, stopToken);

      const replacement = makeRunningRun({
        id: 'run-2',
        executionId: 'execution-2',
        ownerInstanceId: 'instance-b',
      });

      const startToken = 'start-token';

      expect(await storeB.tryAcquire(WAREHOUSE_ID, startToken)).toBe(true);

      expect(await storeB.compareAndSet(WAREHOUSE_ID, startToken, null, replacement)).toBe(
        'applied',
      );

      expect(await storeA.compareAndSet(WAREHOUSE_ID, oldToken, original, failed)).toBe(
        'lock-lost',
      );

      expect(await storeB.get(WAREHOUSE_ID)).toEqual(replacement);
    });

    it('rejects persisted error state without diagnostic details', async () => {
      const failed = makeErrorRun(makeRunningRun());

      await redisA.set(
        runKey(),
        JSON.stringify({
          ...failed,
          error: undefined,
        }),
      );

      await expect(storeB.get(WAREHOUSE_ID)).rejects.toThrow(SimulationStateCorruptError);
    });
  });
  describe('runner start compensation', () => {
    function compensationTarget(run: RunningSimulationRun, kind: 'idle' | 'paused' | 'error') {
      if (kind === 'idle') return null;
      if (kind === 'paused') return makePausedRun(run);
      return {
        ...makeErrorRun(run),
        error: {
          code: 'RUNNER_START_FAILED',
          message: 'Failed to start simulation runner',
          tick: run.state.tick + 1,
        },
      };
    }

    it.each(['idle', 'paused', 'error'] as const)(
      'compensates a failed runner start to %s and fences the old execution',
      async (kind) => {
        const initial = makeRunningRun();
        const advanced = step(initial.state);
        if (!advanced.success) throw new Error('Simulation step failed');
        const run = { ...initial, state: advanced.state };
        const target = compensationTarget(run, kind);
        const previous = kind === 'paused' ? makePausedRun(run) : null;

        expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
        if (previous) {
          expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, null, previous)).toBe('applied');
        }
        expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, previous, run)).toBe('applied');
        expect(await storeA.hasActiveHeartbeat(WAREHOUSE_ID, run)).toBe(true);
        expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, target)).toBe('applied');
        expect(await storeB.get(WAREHOUSE_ID)).toEqual(target);
        expect(await redisB.get(heartbeatKey())).toBeNull();
        expect(await redisB.pttl(runKey())).toBe(target === null ? -2 : -1);
        expect(await storeA.release(WAREHOUSE_ID, TOKEN_A)).toBe(true);

        expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
        expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, run, run)).toBe('conflict');
        expect(await storeB.get(WAREHOUSE_ID)).toEqual(target);
        expect(await redisB.get(heartbeatKey())).toBeNull();
      },
    );

    it.each(['idle', 'paused', 'error'] as const)(
      'rejects compensation to %s after lock loss',
      async (kind) => {
        const run = await seedRunningRun();
        expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
        await expireLock();
        expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
        const heartbeat = await redisB.get(heartbeatKey());
        expect(heartbeat).not.toBeNull();
        expect(
          await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, compensationTarget(run, kind)),
        ).toBe('lock-lost');
        expect(await storeB.get(WAREHOUSE_ID)).toEqual(run);
        expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
        expect(await redisB.get(lockKey())).toBe(TOKEN_B);
      },
    );

    it.each(['idle', 'paused', 'error'] as const)(
      'rejects compensation to %s for a superseded execution even with a valid lock',
      async (kind) => {
        const run = await seedRunningRun();
        const paused = makePausedRun(run);
        expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
        expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, run, paused)).toBe('applied');
        const replacement = {
          ...run,
          executionId: 'replacement-execution',
          ownerInstanceId: 'instance-b',
        };
        expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, paused, replacement)).toBe(
          'applied',
        );
        expect(await storeB.release(WAREHOUSE_ID, TOKEN_B)).toBe(true);
        expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
        const heartbeat = await redisB.get(heartbeatKey());
        expect(heartbeat).not.toBeNull();
        expect(
          await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, compensationTarget(run, kind)),
        ).toBe('conflict');
        expect(await storeB.get(WAREHOUSE_ID)).toEqual(replacement);
        expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
      },
    );

    it.each(['idle', 'paused', 'error'] as const)(
      'enforces heartbeat guards for compensation to %s after lease expiration',
      async (kind) => {
        const run = await seedRunningRun();
        expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
        expect(await redisA.pexpire(heartbeatKey(), 1)).toBe(1);
        await expect
          .poll(() => redisA.get(heartbeatKey()), { timeout: 2_000, interval: 20 })
          .toBeNull();
        expect(
          await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, compensationTarget(run, kind)),
        ).toBe(kind === 'idle' ? 'applied' : 'conflict');
        expect(await storeB.get(WAREHOUSE_ID)).toEqual(kind === 'idle' ? null : run);
        expect(await redisB.get(heartbeatKey())).toBeNull();
        if (kind !== 'idle') {
          const interrupted = { ...makePausedRun(run), status: 'interrupted' as const };
          expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, run, interrupted)).toBe(
            'applied',
          );
          expect(await storeB.get(WAREHOUSE_ID)).toEqual(interrupted);
          expect(await redisB.get(heartbeatKey())).toBeNull();
        }
      },
    );
  });

  describe('resetCorruptState', () => {
    it.each([
      ['invalid JSON', (): string => '{invalid-json'],
      ['invalid structure', () => JSON.stringify({ status: 'running' })],
      [
        'invalid nested state',
        () => {
          const run = makeRunningRun();
          return JSON.stringify({ ...run, state: { ...run.state, tick: -1 } });
        },
      ],
      [
        'warehouse mismatch',
        () => JSON.stringify(makeRunningRun({ warehouseId: OTHER_WAREHOUSE_ID })),
      ],
    ] as const)('removes corrupt state with %s and its heartbeat', async (_kind, makeRaw) => {
      await seedRunningRun();
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
      await redisA.set(runKey(), makeRaw());
      expect(await redisA.get(heartbeatKey())).not.toBeNull();
      expect(await storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).toBe('applied');
      expect(await redisB.get(runKey())).toBeNull();
      expect(await redisB.get(heartbeatKey())).toBeNull();
      expect(await redisB.get(lockKey())).toBe(TOKEN_A);
    });

    it.each(['running', 'paused', 'error', 'interrupted'] as const)(
      'preserves valid %s state',
      async (status) => {
        const running = await seedRunningRun();
        const run =
          status === 'running'
            ? running
            : status === 'error'
              ? makeErrorRun(running)
              : { ...makePausedRun(running), status };
        expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
        if (status !== 'running') {
          await redisA.set(runKey(), JSON.stringify(run));
          await redisA.del(heartbeatKey());
        }
        const raw = await redisA.get(runKey());
        const heartbeat = await redisA.get(heartbeatKey());
        expect(await storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).toBe('conflict');
        expect(await redisB.get(runKey())).toBe(raw);
        expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
      },
    );

    it('rejects reset when the run is absent without deleting heartbeat', async () => {
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
      await redisA.set(heartbeatKey(), 'orphan', 'PX', HEARTBEAT_TTL_MS);
      expect(await storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).toBe('conflict');
      expect(await redisB.get(heartbeatKey())).toBe('orphan');
    });

    it.each(['missing', 'foreign', 'expired'] as const)(
      'preserves corrupt state when the lock is %s',
      async (kind) => {
        await seedRunningRun();
        await redisA.set(runKey(), '{invalid-json');
        if (kind !== 'missing') {
          expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
          if (kind === 'expired') await expireLock();
        }
        const heartbeat = await redisA.get(heartbeatKey());
        expect(
          await storeB.resetCorruptState(WAREHOUSE_ID, kind === 'expired' ? TOKEN_A : TOKEN_B),
        ).toBe('lock-lost');
        expect(await redisB.get(runKey())).toBe('{invalid-json');
        expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
      },
    );

    it.each(['valid', 'corrupt', 'missing', 'replacement-lock'] as const)(
      'rejects reset when state or lock changes before Lua: %s',
      async (kind) => {
        await seedRunningRun();
        await redisA.set(runKey(), '{invalid-json');
        expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
        const replacement = JSON.stringify(makeRunningRun({ id: 'replacement' }));
        const originalEval = redisA.eval.bind(redisA);
        const spy = vi.spyOn(redisA, 'eval');
        spy.mockImplementationOnce(async (...args) => {
          if (kind === 'replacement-lock') {
            await redisB.set(lockKey(), TOKEN_B, 'PX', LOCK_TTL_MS);
          } else if (kind === 'missing') {
            await redisB.del(runKey());
          } else {
            await redisB.set(runKey(), kind === 'valid' ? replacement : '{other-corruption');
          }
          return Reflect.apply(originalEval, redisA, args);
        });
        const heartbeat = await redisB.get(heartbeatKey());
        try {
          expect(await storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).toBe(
            kind === 'replacement-lock' ? 'lock-lost' : 'conflict',
          );
          expect(spy).toHaveBeenCalledTimes(1);
          expect(await redisB.get(runKey())).toBe(
            kind === 'valid'
              ? replacement
              : kind === 'missing'
                ? null
                : kind === 'corrupt'
                  ? '{other-corruption'
                  : '{invalid-json',
          );
          expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
          expect(await redisB.get(lockKey())).toBe(kind === 'replacement-lock' ? TOKEN_B : TOKEN_A);
        } finally {
          spy.mockRestore();
        }
      },
    );

    it('preserves another warehouse and fences the old execution after reset', async () => {
      const old = await seedRunningRun();
      const other = await seedRunningRun(makeRunningRun({ warehouseId: OTHER_WAREHOUSE_ID }));
      const otherHeartbeat = await redisA.get(heartbeatKey(OTHER_WAREHOUSE_ID));
      await redisA.set(runKey(), '{invalid-json');
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
      expect(await storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).toBe('applied');
      expect(await storeA.release(WAREHOUSE_ID, TOKEN_A)).toBe(true);
      expect(await storeB.tryAcquire(WAREHOUSE_ID, TOKEN_B)).toBe(true);
      const replacement = makeRunningRun({ id: 'replacement', executionId: 'new-execution' });
      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, null, replacement)).toBe('applied');
      expect(await storeB.compareAndSet(WAREHOUSE_ID, TOKEN_B, old, old)).toBe('conflict');
      expect(await storeA.get(WAREHOUSE_ID)).toEqual(replacement);
      expect(await storeA.get(OTHER_WAREHOUSE_ID)).toEqual(other);
      expect(await redisA.get(heartbeatKey(OTHER_WAREHOUSE_ID))).toBe(otherHeartbeat);
    });

    it('does not delete data when Redis read fails', async () => {
      await seedRunningRun();
      await redisA.set(runKey(), '{invalid-json');
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
      const heartbeat = await redisB.get(heartbeatKey());
      const error = new Error('Redis read failed');
      const spy = vi.spyOn(redisA, 'get').mockRejectedValueOnce(error);
      try {
        await expect(storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).rejects.toBe(error);
        expect(await redisB.get(runKey())).toBe('{invalid-json');
        expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
      } finally {
        spy.mockRestore();
      }
    });

    it('propagates a failed reset write without retrying', async () => {
      await seedRunningRun();
      await redisA.set(runKey(), '{invalid-json');
      expect(await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A)).toBe(true);
      const heartbeat = await redisB.get(heartbeatKey());
      const error = new Error('Redis write failed');
      const spy = vi.spyOn(redisA, 'eval').mockRejectedValueOnce(error);
      try {
        await expect(storeA.resetCorruptState(WAREHOUSE_ID, TOKEN_A)).rejects.toBe(error);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(await redisB.get(runKey())).toBe('{invalid-json');
        expect(await redisB.get(heartbeatKey())).toBe(heartbeat);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('warehouse isolation', () => {
    it('stores independent simulations for different warehouses', async () => {
      const first = await seedRunningRun();

      const second = makeRunningRun({
        id: 'run-2',
        warehouseId: OTHER_WAREHOUSE_ID,
      });

      await seedRunningRun(second);

      expect(await storeA.get(WAREHOUSE_ID)).toEqual(first);

      expect(await storeA.get(OTHER_WAREHOUSE_ID)).toEqual(second);
    });

    it('does not remove another warehouse simulation', async () => {
      const first = await seedRunningRun();

      const second = await seedRunningRun(
        makeRunningRun({
          id: 'run-2',
          warehouseId: OTHER_WAREHOUSE_ID,
        }),
      );

      await storeA.tryAcquire(WAREHOUSE_ID, TOKEN_A);

      expect(await storeA.compareAndSet(WAREHOUSE_ID, TOKEN_A, first, null)).toBe('applied');

      expect(await storeA.get(WAREHOUSE_ID)).toBeNull();

      expect(await storeB.get(OTHER_WAREHOUSE_ID)).toEqual(second);
    });
  });

  describe('connection failures', () => {
    it('does not treat unavailable Redis as missing state', async () => {
      const disconnectedRedis = new Redis(REDIS_URL!, simulationRedisClientOptions());

      disconnectedRedis.disconnect();

      const store = new RedisSimulationStateStore(
        async () => disconnectedRedis,
        prefix,
        LOCK_TTL_MS,
        HEARTBEAT_TTL_MS,
      );

      const result = store.get(WAREHOUSE_ID);

      await expect(result).rejects.toThrow();
      await expect(result).rejects.not.toThrow(SimulationStateCorruptError);
    });
  });
});
