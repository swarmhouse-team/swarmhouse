import { createSimulation, dispatch, step } from '@robots/simulation';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';
import { WarehouseForbiddenError } from '../../../../warehouse/application/errors/application.errors';

import type {
  ErrorSimulationRun,
  PausedSimulationRun,
  RunningSimulationRun,
  SimulationRun,
} from '../../../domain/simulation-run';

import { SimulationBusyError } from '../../errors/simulation-busy.error';
import { SimulationStateConflictError } from '../../errors/simulation-state-conflict.error';
import { SimulationStateCorruptError } from '../../errors/simulation-state-corrupt.error';
import { SimulationStoreUnavailableError } from '../../errors/simulation-store-unavailable.error';

import { toSimulationInitConfig } from '../../mapping/warehouse-map.mapper';

import type { SimulationExecutionEventsPublisher } from '../../ports/simulation-execution-events.publisher';
import type { SimulationRunnerPort } from '../../ports/simulation-runner.port';
import type { SimulationStateStore } from '../../ports/simulation-state.store';

import { SimulationLockService } from '../../services/simulation-lock.service';

import { StopSimulation } from './stop-simulation.use-case';

const WAREHOUSE_ID = 'warehouse-1';
const ACTOR_USER_ID = 'user-1';
const OWNER_INSTANCE_ID = 'api-instance-1';

const INPUT = {
  warehouseId: WAREHOUSE_ID,
  actorUserId: ACTOR_USER_ID,
};

function makeRunningRun(): RunningSimulationRun {
  const initialized = createSimulation(
    toSimulationInitConfig(
      {
        id: 'map-1',
        warehouseId: WAREHOUSE_ID,

        width: 7,
        height: 6,

        obstacles: [{ x: 3, y: 2 }],

        stations: [
          {
            id: 'station-1',
            name: 'Pickup',
            x: 2,
            y: 2,
          },
          {
            id: 'station-2',
            name: 'Delivery',
            x: 5,
            y: 4,
          },
        ],

        robots: [
          {
            id: 'robot-1',
            name: 'Robot 1',
            x: 0,
            y: 0,
          },
        ],
      },
      {
        cargoHandlingTicks: 2,
        maxSearchTicks: 100,
      },
    ),
  );

  if (!initialized.success) {
    throw new Error('Failed to initialize test simulation');
  }

  const dispatched = dispatch(initialized.state, {
    type: 'CREATE_TASK',
    task: {
      id: 'task-1',
      pickupStationId: 'station-1',
      deliveryStationId: 'station-2',
    },
  });

  if (!dispatched.success) {
    throw new Error('Failed to create test task');
  }

  const stepped = step(dispatched.state);

  if (!stepped.success) {
    throw new Error('Failed to execute test tick');
  }

  return {
    id: 'existing-run',
    warehouseId: WAREHOUSE_ID,
    status: 'running',
    state: stepped.state,
    executionId: 'existing-execution',
    ownerInstanceId: OWNER_INSTANCE_ID,
  };
}

function makePausedRun(): PausedSimulationRun {
  const running = makeRunningRun();

  return {
    id: running.id,
    warehouseId: running.warehouseId,
    status: 'paused',
    state: running.state,
  };
}

function makeErrorRun(): ErrorSimulationRun {
  const paused = makePausedRun();

  return {
    ...paused,
    status: 'error',
    error: {
      code: 'ENGINE_EXCEPTION',
      message: 'Unexpected simulation engine error',
      tick: paused.state.tick + 1,
    },
  };
}

function setup(initial: SimulationRun | null = makeRunningRun()) {
  let current = initial;
  let heldToken: string | null = null;
  let nextId = 0;

  const ids = {
    next: vi.fn(() => `id-${++nextId}`),
  } satisfies IdGenerator;

  const logger = {
    debug: vi.fn<LoggerPort['debug']>(),
    info: vi.fn<LoggerPort['info']>(),
    warn: vi.fn<LoggerPort['warn']>(),
    error: vi.fn<LoggerPort['error']>(),
  } satisfies LoggerPort;

  const warehouseAccess = {
    requireOwner: vi.fn<WarehouseAccess['requireOwner']>().mockResolvedValue(undefined),
  };

  const store = {
    get: vi.fn<SimulationStateStore['get']>().mockImplementation(async () => current),

    tryAcquire: vi
      .fn<SimulationStateStore['tryAcquire']>()
      .mockImplementation(async (_warehouseId, token) => {
        if (heldToken !== null) {
          return false;
        }

        heldToken = token;

        return true;
      }),

    release: vi
      .fn<SimulationStateStore['release']>()
      .mockImplementation(async (_warehouseId, token) => {
        if (heldToken !== token) {
          return false;
        }

        heldToken = null;

        return true;
      }),

    hasActiveHeartbeat: vi.fn<SimulationStateStore['hasActiveHeartbeat']>().mockResolvedValue(true),

    resetCorruptState: vi
      .fn<SimulationStateStore['resetCorruptState']>()
      .mockResolvedValue('conflict'),

    compareAndSet: vi
      .fn<SimulationStateStore['compareAndSet']>()
      .mockImplementation(async (_warehouseId, token, expected, next) => {
        if (heldToken !== token) {
          return 'lock-lost';
        }

        if (current === null) {
          if (expected !== null) {
            return 'conflict';
          }
        } else {
          if (
            expected === null ||
            current.id !== expected.id ||
            current.status !== expected.status
          ) {
            return 'conflict';
          }

          if (
            current.status === 'running' &&
            (expected.status !== 'running' ||
              current.executionId !== expected.executionId ||
              current.ownerInstanceId !== expected.ownerInstanceId)
          ) {
            return 'conflict';
          }
        }

        current = next;

        return 'applied';
      }),
  } satisfies SimulationStateStore;

  const runner = {
    start: vi.fn<SimulationRunnerPort['start']>(),
    stop: vi.fn<SimulationRunnerPort['stop']>(),
    isRunning: vi.fn<SimulationRunnerPort['isRunning']>().mockReturnValue(false),
  } satisfies SimulationRunnerPort;

  const publisher = {
    publishStopped: vi
      .fn<SimulationExecutionEventsPublisher['publishStopped']>()
      .mockResolvedValue(undefined),
  } satisfies SimulationExecutionEventsPublisher;

  const lock = new SimulationLockService(store, ids, logger);

  const useCase = new StopSimulation(warehouseAccess, store, lock, runner, logger, publisher);

  return {
    useCase,
    warehouseAccess,
    store,
    runner,
    publisher,
    logger,
    getCurrent: () => current,
    setCurrent: (next: SimulationRun | null) => {
      current = next;
    },
  };
}

describe('StopSimulation', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('successful stop', () => {
    it('removes a running simulation and stops its execution', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const result = await ctx.useCase.execute(INPUT);

      expect(result).toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        ACTOR_USER_ID,
      );

      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        expect.any(String),
        expect.objectContaining({
          id: running.id,
          status: 'running',
          executionId: running.executionId,
          ownerInstanceId: running.ownerInstanceId,
        }),
        null,
      );

      expect(ctx.runner.stop).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledTimes(1);

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });

    it.each([
      makePausedRun(),
      makeErrorRun(),
      {
        ...makePausedRun(),
        status: 'interrupted' as const,
      },
    ])('removes a simulation in $status status without stopping an execution', async (run) => {
      const ctx = setup(run);

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        expect.any(String),
        expect.objectContaining({
          id: run.id,
          status: run.status,
        }),
        null,
      );

      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('returns success when the simulation is already idle', async () => {
      const ctx = setup(null);

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('is idempotent when stop is called repeatedly', async () => {
      const ctx = setup();

      const first = await ctx.useCase.execute(INPUT);
      const second = await ctx.useCase.execute(INPUT);

      expect(second).toEqual(first);

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(2);
      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);

      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);
    });

    it('does not stop the runner before receiving CAS confirmation', async () => {
      const ctx = setup();

      let confirm!: () => void;

      const confirmation = new Promise<void>((resolve) => {
        confirm = resolve;
      });

      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);

          await confirmation;

          return 'applied';
        },
      );

      const pendingStop = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();

      confirm();

      await expect(pendingStop).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);

      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);
    });
  });

  describe('authorization', () => {
    it.each(['idle', 'running'] as const)(
      'rejects unauthorized stop in %s status before accessing the store',
      async (status) => {
        const initial = status === 'running' ? makeRunningRun() : null;

        const ctx = setup(initial);

        const error = new WarehouseForbiddenError();

        ctx.warehouseAccess.requireOwner.mockRejectedValue(error);

        await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

        expect(ctx.getCurrent()).toBe(initial);

        expect(ctx.store.tryAcquire).not.toHaveBeenCalled();
        expect(ctx.store.get).not.toHaveBeenCalled();
        expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
        expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
        expect(ctx.store.release).not.toHaveBeenCalled();

        expect(ctx.runner.stop).not.toHaveBeenCalled();

        expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      },
    );
  });

  describe('lock and store failures', () => {
    it('rejects stop when the lock waiting timeout expires', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      ctx.store.tryAcquire.mockResolvedValue(false);

      const pendingStop = ctx.useCase.execute(INPUT);

      const rejection = expect(pendingStop).rejects.toBeInstanceOf(SimulationBusyError);

      await vi.advanceTimersByTimeAsync(10_000);

      await rejection;

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });

    it('returns a store unavailable error when acquisition fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const error = new Error('Redis unavailable');

      ctx.store.tryAcquire.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });

    it('wraps a store read failure and releases the lock', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const error = new Error('Redis read failed');

      ctx.store.get.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.stop.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'read',
      });
    });
  });

  describe('corrupt state reset', () => {
    it('resets corrupt state under the warehouse lock and returns idle', async () => {
      const ctx = setup();
      const error = new SimulationStateCorruptError();

      ctx.store.get.mockRejectedValueOnce(error);
      ctx.store.resetCorruptState.mockImplementationOnce(async () => {
        ctx.setCurrent(null);

        return 'applied';
      });

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();
      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        ACTOR_USER_ID,
      );
      expect(ctx.store.resetCorruptState).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');

      const calls = [
        ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[0],
        ctx.store.tryAcquire.mock.invocationCallOrder[0],
        ctx.store.get.mock.invocationCallOrder[0],
        ctx.store.resetCorruptState.mock.invocationCallOrder[0],
        ctx.store.release.mock.invocationCallOrder[0],
      ];

      expect(calls.every((call) => call !== undefined)).toBe(true);
      expect(calls).toEqual([...calls].sort((a, b) => (a ?? 0) - (b ?? 0)));
      expect(new Set(calls).size).toBe(calls.length);

      expect(ctx.logger.error).toHaveBeenCalledWith('simulation.stop.state_corrupt', {
        warehouseId: WAREHOUSE_ID,
        operation: 'read',
      });
      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.stop.corrupt_state_reset', {
        warehouseId: WAREHOUSE_ID,
        reason: error.message,
      });

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.store.resetCorruptState).toHaveBeenCalledTimes(1);
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });

    it.each(['conflict', 'lock-lost'] as const)(
      'rejects stop without retrying when corrupt state reset returns %s',
      async (reason) => {
        const running = makeRunningRun();
        const ctx = setup(running);

        ctx.store.get.mockRejectedValueOnce(new SimulationStateCorruptError());
        ctx.store.resetCorruptState.mockResolvedValueOnce(reason);

        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationStateConflictError',
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.getCurrent()).toBe(running);
        expect(ctx.store.resetCorruptState).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
        expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
        expect(ctx.runner.stop).not.toHaveBeenCalled();
        expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
        expect(ctx.logger.warn).not.toHaveBeenCalledWith(
          'simulation.stop.corrupt_state_reset',
          expect.anything(),
        );
      },
    );

    it('returns a store unavailable error when corrupt state reset fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new Error('Redis reset failed');

      ctx.store.get.mockRejectedValueOnce(new SimulationStateCorruptError());
      ctx.store.resetCorruptState.mockRejectedValueOnce(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.resetCorruptState).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.stop.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'write',
      });
      expect(ctx.logger.warn).not.toHaveBeenCalledWith(
        'simulation.stop.corrupt_state_reset',
        expect.anything(),
      );
    });

    it('does not retry or report success when the reset response is lost', async () => {
      const ctx = setup();
      const error = new Error('Redis reset response timeout');

      ctx.store.get.mockRejectedValueOnce(new SimulationStateCorruptError());
      ctx.store.resetCorruptState.mockImplementationOnce(async () => {
        ctx.setCurrent(null);

        throw error;
      });

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBeNull();
      expect(ctx.store.resetCorruptState).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.logger.warn).not.toHaveBeenCalledWith(
        'simulation.stop.corrupt_state_reset',
        expect.anything(),
      );

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.store.resetCorruptState).toHaveBeenCalledTimes(1);
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });

    it('does not reset state when corruption is reported during the normal CAS write', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new SimulationStateCorruptError();

      ctx.store.compareAndSet.mockRejectedValueOnce(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.resetCorruptState).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
    });
  });

  describe('CAS failures', () => {
    it.each(['conflict', 'lock-lost'] as const)(
      'rejects stop without retrying when CAS returns %s',
      async (reason) => {
        const running = makeRunningRun();
        const ctx = setup(running);

        ctx.store.compareAndSet.mockResolvedValue(reason);

        const pendingStop = ctx.useCase.execute(INPUT);

        await expect(pendingStop).rejects.toBeInstanceOf(SimulationStateConflictError);

        await expect(pendingStop).rejects.toMatchObject({
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.getCurrent()).toBe(running);

        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);

        expect(ctx.runner.stop).not.toHaveBeenCalled();

        expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

        expect(ctx.store.release).toHaveBeenCalledTimes(1);
      },
    );

    it('preserves a store unavailable error without stopping the runner', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const error = new SimulationStoreUnavailableError();

      ctx.store.compareAndSet.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.stop.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'write',
      });
    });

    it('does not retry or stop the runner when CAS confirmation is lost', async () => {
      const ctx = setup();

      const error = new Error('Redis response timeout');

      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);

          throw error;
        },
      );

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('runner and release failures', () => {
    it('preserves a successful stop when runner cancellation fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      ctx.runner.stop.mockImplementationOnce(() => {
        throw new Error('Runner stop failed');
      });

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.stop.runner_stop_failed', {
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });

    it('preserves a successful stop when lock release fails', async () => {
      const ctx = setup();

      ctx.store.release.mockRejectedValue(new Error('Redis release failed'));

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.lock.release_failed', {
        warehouseId: WAREHOUSE_ID,
      });

      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);
    });
  });

  describe('concurrent operations', () => {
    it('waits for the current tick to complete before deleting the simulation', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const tickToken = 'tick-lock';

      expect(await ctx.store.tryAcquire(WAREHOUSE_ID, tickToken)).toBe(true);

      const pendingStop = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      const stepped = step(running.state);

      if (!stepped.success) {
        throw new Error('Failed to execute test tick');
      }

      const updated: RunningSimulationRun = {
        ...running,
        state: stepped.state,
      };

      expect(await ctx.store.compareAndSet(WAREHOUSE_ID, tickToken, running, updated)).toBe(
        'applied',
      );

      expect(ctx.getCurrent()).toEqual(updated);

      expect(await ctx.store.release(WAREHOUSE_ID, tickToken)).toBe(true);

      await vi.advanceTimersByTimeAsync(100);

      await expect(pendingStop).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });

    it('deletes the simulation only once for two concurrent stop commands', async () => {
      const ctx = setup();

      const first = ctx.useCase.execute(INPUT);
      const second = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(100);

      const results = await Promise.all([first, second]);

      expect(results).toEqual([
        {
          warehouseId: WAREHOUSE_ID,
          status: 'idle',
        },
        {
          warehouseId: WAREHOUSE_ID,
          status: 'idle',
        },
      ]);

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(2);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);

      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);
    });
  });

  describe('execution stopped notification', () => {
    it('publishes the identity of a simulation owned by another API instance', async () => {
      const running: RunningSimulationRun = {
        ...makeRunningRun(),
        ownerInstanceId: 'api-instance-2',
      };

      const ctx = setup(running);

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });

    it('publishes only after the lock release attempt completes', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const originalRelease = ctx.store.release.getMockImplementation();

      if (!originalRelease) {
        throw new Error('Expected lock release implementation');
      }

      let finishRelease!: () => void;

      const releaseGate = new Promise<void>((resolve) => {
        finishRelease = resolve;
      });

      ctx.store.release.mockImplementationOnce(async (warehouseId, token) => {
        await releaseGate;

        return originalRelease(warehouseId, token);
      });

      const pendingStop = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

      const releaseCallsBeforeCompletion = ctx.store.release.mock.calls.length;
      const publicationCallsBeforeRelease = ctx.publisher.publishStopped.mock.calls.length;

      finishRelease();

      await expect(pendingStop).resolves.toMatchObject({
        status: 'idle',
      });

      expect(releaseCallsBeforeCompletion).toBe(1);
      expect(publicationCallsBeforeRelease).toBe(0);

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });

    it('preserves a successful stop when event publication fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      ctx.publisher.publishStopped.mockRejectedValueOnce(new Error('Redis publication failed'));

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.stop.publish_stopped_failed', {
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });
  });
});
