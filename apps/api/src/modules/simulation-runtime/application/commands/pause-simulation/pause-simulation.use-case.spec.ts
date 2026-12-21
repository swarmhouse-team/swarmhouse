import { createSimulation, dispatch, step } from '@robots/simulation';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';
import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';
import { WarehouseForbiddenError } from '../../../../warehouse/application/errors/application.errors';

import type {
  ErrorSimulationRun,
  InterruptedSimulationRun,
  PausedSimulationRun,
  RunningSimulationRun,
  SimulationRun,
} from '../../../domain/simulation-run';

import { SimulationBusyError } from '../../errors/simulation-busy.error';
import { SimulationInvalidTransitionError } from '../../errors/simulation-invalid-transition.error';
import { SimulationStateConflictError } from '../../errors/simulation-state-conflict.error';
import { SimulationStateCorruptError } from '../../errors/simulation-state-corrupt.error';
import { SimulationStoreUnavailableError } from '../../errors/simulation-store-unavailable.error';

import { toSimulationInitConfig } from '../../mapping/warehouse-map.mapper';

import type { SimulationExecutionEventsPublisher } from '../../ports/simulation-execution-events.publisher';
import type { SimulationRunnerPort } from '../../ports/simulation-runner.port';
import type { SimulationStateStore } from '../../ports/simulation-state.store';

import { SimulationLockService } from '../../services/simulation-lock.service';

import { PauseSimulation } from './pause-simulation.use-case';

const WAREHOUSE_ID = 'warehouse-1';
const ACTOR_USER_ID = 'user-1';
const OWNER_INSTANCE_ID = 'api-instance-1';

const INPUT = {
  warehouseId: WAREHOUSE_ID,
  actorUserId: ACTOR_USER_ID,
};

function makeRunningRun(ownerInstanceId = OWNER_INSTANCE_ID): RunningSimulationRun {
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
    ownerInstanceId,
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
function makeInterruptedRun(): InterruptedSimulationRun {
  const paused = makePausedRun();

  return {
    ...paused,
    status: 'interrupted',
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

        if (current !== expected) {
          return 'conflict';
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

  const useCase = new PauseSimulation(warehouseAccess, store, lock, runner, logger, publisher);

  return {
    useCase,
    warehouseAccess,
    store,
    runner,
    publisher,
    ids,
    logger,
    getCurrent: () => current,
    setCurrent: (next: SimulationRun | null) => {
      current = next;
    },
  };
}

describe('PauseSimulation', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('pause from running', () => {
    it('pauses the simulation without changing its state', async () => {
      const running = makeRunningRun();
      const originalState = structuredClone(running.state);

      const ctx = setup(running);

      const result = await ctx.useCase.execute(INPUT);

      expect(result).toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        status: 'paused',
      });

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        ACTOR_USER_ID,
      );

      const paused = ctx.getCurrent();

      if (!paused || paused.status !== 'paused') {
        throw new Error('Expected paused simulation');
      }

      expect(paused).toEqual({
        id: running.id,
        warehouseId: WAREHOUSE_ID,
        status: 'paused',
        state: originalState,
      });

      expect(paused.state).toBe(running.state);

      expect(paused.state.tick).toBeGreaterThan(0);
      expect(paused.state.tasks).toHaveLength(1);
      expect(paused.state.routes.length).toBeGreaterThan(0);

      expect(paused).not.toHaveProperty('executionId');
      expect(paused).not.toHaveProperty('ownerInstanceId');

      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        'id-1',
        running,
        paused,
      );

      expect(ctx.runner.stop).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.ids.next).toHaveBeenCalledTimes(1);

      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');

      const calls = [
        ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[0],
        ctx.store.tryAcquire.mock.invocationCallOrder[0],
        ctx.store.get.mock.invocationCallOrder[0],
        ctx.store.hasActiveHeartbeat.mock.invocationCallOrder[0],
        ctx.store.compareAndSet.mock.invocationCallOrder[0],
        ctx.runner.stop.mock.invocationCallOrder[0],
        ctx.store.release.mock.invocationCallOrder[0],
      ];

      expect(calls.every((call) => call !== undefined)).toBe(true);

      expect(calls).toEqual([...calls].sort((a, b) => (a ?? 0) - (b ?? 0)));

      expect(new Set(calls).size).toBe(calls.length);
    });

    it('can pause a simulation owned by another API instance', async () => {
      const running = makeRunningRun('api-instance-2');

      const ctx = setup(running);

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        status: 'paused',
      });

      expect(ctx.getCurrent()).toMatchObject({
        status: 'paused',
        state: running.state,
      });

      expect(ctx.runner.stop).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: 'api-instance-2',
      });

      expect(ctx.publisher.publishStopped).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: 'api-instance-2',
      });

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('existing simulation status', () => {
    it('is idempotent when the simulation is already paused', async () => {
      const paused = makePausedRun();

      const ctx = setup(paused);

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: paused.id,
        status: 'paused',
      });

      expect(ctx.getCurrent()).toBe(paused);

      expect(ctx.store.hasActiveHeartbeat).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.ids.next).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('rejects pause when the simulation is idle', async () => {
      const ctx = setup(null);

      const promise = ctx.useCase.execute(INPUT);

      await expect(promise).rejects.toBeInstanceOf(SimulationInvalidTransitionError);

      await expect(promise).rejects.toMatchObject({
        warehouseId: WAREHOUSE_ID,
        command: 'pause',
        status: 'idle',
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('rejects pause when the simulation is in error status', async () => {
      const failed = makeErrorRun();

      const ctx = setup(failed);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationInvalidTransitionError',
        warehouseId: WAREHOUSE_ID,
        command: 'pause',
        status: 'error',
      });

      expect(ctx.getCurrent()).toBe(failed);

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
    it('rejects pause when the simulation is interrupted', async () => {
      const interrupted = makeInterruptedRun();

      const ctx = setup(interrupted);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationInvalidTransitionError',
        warehouseId: WAREHOUSE_ID,
        command: 'pause',
        status: 'interrupted',
      });

      expect(ctx.getCurrent()).toBe(interrupted);

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('heartbeat lifecycle', () => {
    it.each([OWNER_INSTANCE_ID, 'api-instance-2'])(
      'interrupts an expired execution owned by %s before pause',
      async (ownerInstanceId) => {
        const running = makeRunningRun(ownerInstanceId);
        const ctx = setup(running);
        ctx.store.hasActiveHeartbeat.mockResolvedValue(false);

        const interrupted = {
          id: running.id,
          warehouseId: running.warehouseId,
          status: 'interrupted',
          state: running.state,
        };

        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationInvalidTransitionError',
          warehouseId: WAREHOUSE_ID,
          command: 'pause',
          status: 'interrupted',
        });

        expect(ctx.getCurrent()).toEqual(interrupted);
        expect(ctx.getCurrent()?.state).toBe(running.state);
        expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, running);
        expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
          WAREHOUSE_ID,
          'id-1',
          running,
          interrupted,
        );
        expect(ctx.runner.start).not.toHaveBeenCalled();
        expect(ctx.runner.stop).not.toHaveBeenCalled();
        expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
        expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');

        const calls = [
          ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[0],
          ctx.store.tryAcquire.mock.invocationCallOrder[0],
          ctx.store.get.mock.invocationCallOrder[0],
          ctx.store.hasActiveHeartbeat.mock.invocationCallOrder[0],
          ctx.store.compareAndSet.mock.invocationCallOrder[0],
          ctx.store.release.mock.invocationCallOrder[0],
        ];
        expect(calls.every((call) => call !== undefined)).toBe(true);
        expect(calls).toEqual([...calls].sort((a, b) => (a ?? 0) - (b ?? 0)));
        expect(new Set(calls).size).toBe(calls.length);
      },
    );

    it('does not change the run when reading the heartbeat fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new Error('Redis heartbeat read failed');
      ctx.store.hasActiveHeartbeat.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.pause.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'heartbeat',
      });
      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
    });

    it.each(['conflict', 'lock-lost'] as const)(
      'does not retry or report interruption when interruption CAS returns %s',
      async (reason) => {
        const running = makeRunningRun();
        const ctx = setup(running);
        ctx.store.hasActiveHeartbeat.mockResolvedValue(false);
        ctx.store.compareAndSet.mockResolvedValue(reason);

        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationStateConflictError',
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.getCurrent()).toBe(running);
        expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
          WAREHOUSE_ID,
          'id-1',
          running,
          expect.objectContaining({ status: 'interrupted' }),
        );
        expect(ctx.runner.start).not.toHaveBeenCalled();
        expect(ctx.runner.stop).not.toHaveBeenCalled();
        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.store.release).toHaveBeenCalledTimes(1);
      },
    );

    it('preserves a write failure when interruption was not committed', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new Error('Redis interruption write failed');
      ctx.store.hasActiveHeartbeat.mockResolvedValue(false);
      ctx.store.compareAndSet.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('recognizes interruption on the next command after a lost CAS response', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new Error('Redis interruption response lost');
      ctx.store.hasActiveHeartbeat.mockResolvedValue(false);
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
      expect(ctx.getCurrent()).toEqual({
        id: running.id,
        warehouseId: running.warehouseId,
        status: 'interrupted',
        state: running.state,
      });

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationInvalidTransitionError',
        command: 'pause',
        status: 'interrupted',
      });
      expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledTimes(1);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });
  });

  describe('authorization', () => {
    it('checks owner permissions even for an already paused simulation', async () => {
      const paused = makePausedRun();

      const ctx = setup(paused);

      const error = new WarehouseForbiddenError();

      ctx.warehouseAccess.requireOwner.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBe(paused);

      expect(ctx.ids.next).not.toHaveBeenCalled();

      expect(ctx.store.tryAcquire).not.toHaveBeenCalled();
      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });
  });

  describe('lock and store failures', () => {
    it('rejects pause after the lock waiting timeout', async () => {
      const running = makeRunningRun();

      const ctx = setup(running);

      ctx.store.tryAcquire.mockResolvedValue(false);

      const promise = ctx.useCase.execute(INPUT);

      const rejection = expect(promise).rejects.toBeInstanceOf(SimulationBusyError);

      await vi.advanceTimersByTimeAsync(10_000);

      await rejection;

      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(100);

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });

    it('returns a store unavailable error when acquisition fails', async () => {
      const ctx = setup();

      const error = new Error('Redis unavailable');

      ctx.store.tryAcquire.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();

      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });

    it('wraps a store read failure and releases the lock', async () => {
      const ctx = setup();

      const error = new Error('Redis read failed');

      ctx.store.get.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.pause.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'read',
      });

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('preserves a corrupt state error without modifying the simulation', async () => {
      const ctx = setup();

      const error = new SimulationStateCorruptError();

      ctx.store.get.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.logger.error).toHaveBeenCalledWith('simulation.pause.state_corrupt', {
        warehouseId: WAREHOUSE_ID,
        operation: 'read',
      });

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('CAS failures', () => {
    it('interrupts the execution when heartbeat expires before pause CAS', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      ctx.store.hasActiveHeartbeat.mockResolvedValueOnce(true).mockResolvedValue(false);
      ctx.store.compareAndSet.mockResolvedValueOnce('conflict');

      const paused = {
        id: running.id,
        warehouseId: running.warehouseId,
        status: 'paused',
        state: running.state,
      };
      const interrupted = { ...paused, status: 'interrupted' };

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationInvalidTransitionError',
        warehouseId: WAREHOUSE_ID,
        command: 'pause',
        status: 'interrupted',
      });

      expect(ctx.getCurrent()).toEqual(interrupted);
      expect(ctx.getCurrent()?.state).toBe(running.state);
      expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledTimes(2);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
      expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
        1,
        WAREHOUSE_ID,
        'id-1',
        running,
        paused,
      );
      expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
        2,
        WAREHOUSE_ID,
        'id-1',
        running,
        interrupted,
      );
      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });

    it.each(['conflict', 'lock-lost'] as const)(
      'does not report interruption when the post-pause-conflict CAS returns %s',
      async (reason) => {
        const running = makeRunningRun();
        const ctx = setup(running);
        ctx.store.hasActiveHeartbeat.mockResolvedValueOnce(true).mockResolvedValue(false);
        ctx.store.compareAndSet.mockResolvedValueOnce('conflict').mockResolvedValueOnce(reason);

        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationStateConflictError',
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.getCurrent()).toBe(running);
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
        expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
          2,
          WAREHOUSE_ID,
          'id-1',
          running,
          expect.objectContaining({ status: 'interrupted' }),
        );
        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.store.release).toHaveBeenCalledTimes(1);
        expect(ctx.runner.stop).not.toHaveBeenCalled();
        expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
      },
    );

    it('does not write again when the post-conflict heartbeat check fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new Error('Redis heartbeat read failed');
      ctx.store.hasActiveHeartbeat.mockResolvedValueOnce(true).mockRejectedValueOnce(error);
      ctx.store.compareAndSet.mockResolvedValueOnce('conflict');

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();
    });

    it.each(['conflict', 'lock-lost'] as const)(
      'rejects pause without retrying when CAS returns %s',
      async (reason) => {
        const running = makeRunningRun();

        const ctx = setup(running);

        ctx.store.compareAndSet.mockResolvedValue(reason);

        const promise = ctx.useCase.execute(INPUT);

        await expect(promise).rejects.toBeInstanceOf(SimulationStateConflictError);

        await expect(promise).rejects.toMatchObject({
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.getCurrent()).toBe(running);

        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.store.get).toHaveBeenCalledTimes(1);
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
        expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledTimes(reason === 'conflict' ? 2 : 1);

        expect(ctx.runner.stop).not.toHaveBeenCalled();

        expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

        expect(ctx.store.release).toHaveBeenCalledTimes(1);
      },
    );

    it('wraps a store write failure without stopping the runner', async () => {
      const running = makeRunningRun();

      const ctx = setup(running);

      const error = new SimulationStoreUnavailableError();

      ctx.store.compareAndSet.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.pause.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'write',
      });

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('does not stop the runner when CAS was applied but its response was lost', async () => {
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

      expect(ctx.getCurrent()).toMatchObject({
        status: 'paused',
      });

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.publisher.publishStopped).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('runner and release failures', () => {
    it('preserves a successful pause when runner stop fails', async () => {
      const running = makeRunningRun();

      const ctx = setup(running);

      ctx.runner.stop.mockImplementationOnce(() => {
        throw new Error('Runner stop failed');
      });

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        status: 'paused',
      });

      expect(ctx.getCurrent()).toMatchObject({
        status: 'paused',
        state: running.state,
      });

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.pause.runner_stop_failed', {
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('preserves a successful pause when lock release fails', async () => {
      const ctx = setup();

      ctx.store.release.mockRejectedValue(new Error('Redis release failed'));

      await expect(ctx.useCase.execute(INPUT)).resolves.toMatchObject({
        status: 'paused',
      });

      expect(ctx.getCurrent()).toMatchObject({
        status: 'paused',
      });

      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.lock.release_failed', {
        warehouseId: WAREHOUSE_ID,
      });
    });
  });

  describe('concurrent operations', () => {
    it('waits for the current tick and pauses its latest state', async () => {
      const running = makeRunningRun();

      const ctx = setup(running);

      const tickToken = 'tick-lock';

      expect(await ctx.store.tryAcquire(WAREHOUSE_ID, tickToken)).toBe(true);

      const pendingPause = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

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

      expect(await ctx.store.release(WAREHOUSE_ID, tickToken)).toBe(true);

      await vi.advanceTimersByTimeAsync(100);

      await expect(pendingPause).resolves.toMatchObject({
        status: 'paused',
      });

      const paused = ctx.getCurrent();

      if (!paused || paused.status !== 'paused') {
        throw new Error('Expected paused simulation');
      }

      expect(paused.state).toEqual(updated.state);

      expect(paused.state.tick).toBe(running.state.tick + 1);

      expect(ctx.store.get).toHaveBeenCalledTimes(1);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });

    it('performs only one state transition for two concurrent pause commands', async () => {
      const ctx = setup();

      const first = ctx.useCase.execute(INPUT);
      const second = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(100);

      const [firstResult, secondResult] = await Promise.all([first, second]);

      expect(firstResult).toEqual(secondResult);

      expect(firstResult.status).toBe('paused');

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(2);
      expect(ctx.store.get).toHaveBeenCalledTimes(2);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);

      expect(ctx.getCurrent()).toMatchObject({
        status: 'paused',
      });
    });
  });

  describe('execution stopped notification', () => {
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

      const pendingPause = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

      const releaseCallsBeforeCompletion = ctx.store.release.mock.calls.length;
      const publicationCallsBeforeRelease = ctx.publisher.publishStopped.mock.calls.length;

      finishRelease();

      await expect(pendingPause).resolves.toMatchObject({
        status: 'paused',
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

    it('preserves a successful pause when event publication fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      ctx.publisher.publishStopped.mockRejectedValueOnce(new Error('Redis publication failed'));

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        status: 'paused',
      });

      expect(ctx.getCurrent()).toMatchObject({
        status: 'paused',
        state: running.state,
      });

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
      expect(ctx.publisher.publishStopped).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.pause.publish_stopped_failed', {
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      });
    });
  });
});
