import { createSimulation, dispatch, step, type SimulationConfig } from '@robots/simulation';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';
import type { WarehouseLifecycleLock } from '../../../../warehouse/application/ports/system/warehouse-lifecycle-lock';
import type { GetWarehouseMap } from '../../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';
import type { GetWarehouseMapResult } from '../../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.types';

import {
  WarehouseForbiddenError,
  WarehouseNotFoundError,
  WarehouseMapNotFoundError,
} from '../../../../warehouse/application/errors/application.errors';

import type {
  ErrorSimulationRun,
  PausedSimulationRun,
  RunningSimulationRun,
  SimulationRun,
} from '../../../domain/simulation-run';

import {
  SimulationBusyError,
  SimulationInitializationError,
  SimulationRunnerStartError,
  SimulationStateCorruptError,
  SimulationStoreUnavailableError,
} from '../../errors';

import type { SimulationRunnerPort, SimulationStateStore } from '../../ports';

import { SimulationLockService } from '../../services';
import { toSimulationInitConfig } from '../../mapping/warehouse-map.mapper';

import { StartSimulation } from './start-simulation.use-case';

vi.mock('@robots/simulation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@robots/simulation')>();

  return {
    ...actual,
    createSimulation: vi.fn(actual.createSimulation),
  };
});

const WAREHOUSE_ID = 'warehouse-1';
const ACTOR_USER_ID = 'user-1';
const OWNER_INSTANCE_ID = 'api-instance-1';

const INPUT = {
  warehouseId: WAREHOUSE_ID,
  actorUserId: ACTOR_USER_ID,
};

const CONFIG: SimulationConfig = {
  cargoHandlingTicks: 5,
  maxSearchTicks: 150,
};

type WarehouseMapSnapshot = GetWarehouseMapResult['snapshot'];

function makeSnapshot(): WarehouseMapSnapshot {
  return {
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
        x: 2,
        y: 1,
      },
    ],
  };
}

function makeMapResult(): GetWarehouseMapResult {
  return {
    snapshot: makeSnapshot(),
    version: 1,
  };
}

function makePausedRun(): PausedSimulationRun {
  const snapshot: WarehouseMapSnapshot = {
    ...makeSnapshot(),
    robots: [
      {
        id: 'robot-1',
        name: 'Robot 1',
        x: 0,
        y: 0,
      },
    ],
  };

  const initialized = createSimulation(
    toSimulationInitConfig(snapshot, {
      cargoHandlingTicks: 2,
      maxSearchTicks: 100,
    }),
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
    status: 'paused',
    state: stepped.state,
  };
}

function makeRunningRun(ownerInstanceId = OWNER_INSTANCE_ID): RunningSimulationRun {
  return {
    ...makePausedRun(),
    status: 'running',
    executionId: 'existing-execution',
    ownerInstanceId,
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

function makeRunner() {
  type Execution = Parameters<SimulationRunnerPort['start']>[0];
  const executions = new Map<string, Execution>();
  const matches = (execution: Execution): boolean => {
    const local = executions.get(execution.warehouseId);
    return (
      local !== undefined &&
      local.id === execution.id &&
      local.executionId === execution.executionId &&
      local.ownerInstanceId === execution.ownerInstanceId
    );
  };

  return {
    start: vi.fn<SimulationRunnerPort['start']>((execution) => {
      executions.set(execution.warehouseId, { ...execution });
    }),
    stop: vi.fn<SimulationRunnerPort['stop']>((execution) => {
      if (matches(execution)) executions.delete(execution.warehouseId);
    }),
    isRunning: vi.fn<SimulationRunnerPort['isRunning']>(matches),
  } satisfies SimulationRunnerPort;
}

function setup(initial: SimulationRun | null = null) {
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

  const getWarehouseMap = {
    execute: vi.fn<GetWarehouseMap['execute']>().mockResolvedValue(makeMapResult()),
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

  const lock = new SimulationLockService(store, ids, logger);
  const warehouseLockEnter = vi
    .fn<(warehouseId: string) => Promise<void>>()
    .mockResolvedValue(undefined);

  const warehouseLockExit = vi.fn<(warehouseId: string) => void>();

  const warehouseLock: WarehouseLifecycleLock = {
    async withLock<T>(warehouseId: string, operation: () => Promise<T>): Promise<T> {
      await warehouseLockEnter(warehouseId);

      try {
        return await operation();
      } finally {
        warehouseLockExit(warehouseId);
      }
    },
  };
  const runner = makeRunner();

  function createUseCase(
    ownerInstanceId: string,
    runnerPort: SimulationRunnerPort,
  ): StartSimulation {
    return new StartSimulation(
      warehouseAccess,
      getWarehouseMap,
      store,
      lock,
      runnerPort,
      ids,
      logger,
      ownerInstanceId,
      CONFIG,
      warehouseLock,
    );
  }

  const useCase = createUseCase(OWNER_INSTANCE_ID, runner);

  return {
    useCase,
    createUseCase,
    warehouseAccess,
    warehouseLockEnter,
    warehouseLockExit,
    getWarehouseMap,
    store,
    runner,
    ids,
    logger,
    getCurrent: () => current,
    setCurrent: (next: SimulationRun | null) => {
      current = next;
    },
  };
}

describe('StartSimulation', () => {
  beforeEach(() => {
    vi.mocked(createSimulation).mockClear();

    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects start when the simulation is interrupted', async () => {
    const interrupted = {
      ...makePausedRun(),
      status: 'interrupted' as const,
    };

    const ctx = setup(interrupted);

    vi.mocked(createSimulation).mockClear();

    await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
      name: 'SimulationInvalidTransitionError',
      warehouseId: WAREHOUSE_ID,
      command: 'start',
      status: 'interrupted',
    });

    expect(ctx.getCurrent()).toBe(interrupted);
    expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
    expect(ctx.runner.start).not.toHaveBeenCalled();
    expect(ctx.runner.stop).not.toHaveBeenCalled();
    expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
    expect(createSimulation).not.toHaveBeenCalled();
    expect(ctx.store.release).toHaveBeenCalledTimes(1);
  });

  describe('start from idle', () => {
    it('creates a new simulation using the current map and configuration', async () => {
      const ctx = setup();

      const result = await ctx.useCase.execute(INPUT);

      expect(result).toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: 'id-2',
        status: 'running',
      });

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(2);

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenNthCalledWith(
        1,
        WAREHOUSE_ID,
        ACTOR_USER_ID,
      );

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenNthCalledWith(
        2,
        WAREHOUSE_ID,
        ACTOR_USER_ID,
      );

      expect(ctx.getWarehouseMap.execute).toHaveBeenCalledExactlyOnceWith(INPUT);

      expect(createSimulation).toHaveBeenCalledTimes(1);

      const run = ctx.getCurrent();

      if (!run || run.status !== 'running') {
        throw new Error('Expected running simulation');
      }

      expect(run.id).toBe('id-2');
      expect(run.executionId).toBe('id-3');
      expect(run.ownerInstanceId).toBe(OWNER_INSTANCE_ID);

      expect(run.state.tick).toBe(0);
      expect(run.state.config).toEqual(CONFIG);

      expect(run.state.grid.width).toBe(7);
      expect(run.state.grid.height).toBe(6);

      expect(run.state.robots).toEqual([
        {
          id: 'robot-1',
          position: { x: 2, y: 1 },
          direction: 'UP',
          status: 'idle',
        },
      ]);

      expect(run.state.tasks).toEqual([]);
      expect(run.state.routes).toEqual([]);

      expect(ctx.store.hasActiveHeartbeat).not.toHaveBeenCalled();

      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        'id-1',
        null,
        run,
      );

      expect(ctx.runner.start).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: 'id-2',
        executionId: 'id-3',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });

      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
    });

    it('checks access, acquires the lock and starts the runner in the correct order', async () => {
      const ctx = setup();

      await ctx.useCase.execute(INPUT);

      const calls = [
        ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[0],
        ctx.store.tryAcquire.mock.invocationCallOrder[0],
        ctx.warehouseLockEnter.mock.invocationCallOrder[0],
        ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[1],
        ctx.store.get.mock.invocationCallOrder[0],
        ctx.getWarehouseMap.execute.mock.invocationCallOrder[0],
        vi.mocked(createSimulation).mock.invocationCallOrder[0],
        ctx.store.compareAndSet.mock.invocationCallOrder[0],
        ctx.runner.start.mock.invocationCallOrder[0],
        ctx.warehouseLockExit.mock.invocationCallOrder[0],
        ctx.store.release.mock.invocationCallOrder[0],
      ];

      expect(calls.every((call) => call !== undefined)).toBe(true);

      expect(calls).toEqual([...calls].sort((a, b) => (a ?? 0) - (b ?? 0)));

      expect(new Set(calls).size).toBe(calls.length);
    });
  });

  describe('existing simulation', () => {
    it('resumes a paused simulation without changing its state', async () => {
      const paused = makePausedRun();
      const originalState = structuredClone(paused.state);

      vi.mocked(createSimulation).mockClear();

      const ctx = setup(paused);

      const result = await ctx.useCase.execute(INPUT);

      expect(result).toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: paused.id,
        status: 'running',
      });

      expect(paused.state.tick).toBeGreaterThan(0);
      expect(paused.state.tasks).toHaveLength(1);
      expect(paused.state.routes.length).toBeGreaterThan(0);

      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(createSimulation).not.toHaveBeenCalled();

      const run = ctx.getCurrent();

      if (!run || run.status !== 'running') {
        throw new Error('Expected resumed simulation');
      }

      expect(run.id).toBe(paused.id);
      expect(run.executionId).toBe('id-2');
      expect(run.ownerInstanceId).toBe(OWNER_INSTANCE_ID);

      expect(run.state).toBe(paused.state);
      expect(run.state).toEqual(originalState);

      expect(run.state.config).toEqual({
        cargoHandlingTicks: 2,
        maxSearchTicks: 100,
      });

      expect(ctx.store.hasActiveHeartbeat).not.toHaveBeenCalled();

      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        'id-1',
        paused,
        run,
      );

      expect(ctx.runner.start).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: paused.id,
        executionId: 'id-2',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });

      expect(ctx.ids.next).toHaveBeenCalledTimes(2);

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('is idempotent when start is called repeatedly', async () => {
      const ctx = setup();

      const first = await ctx.useCase.execute(INPUT);
      const second = await ctx.useCase.execute(INPUT);

      expect(second).toEqual(first);
      expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        ctx.getCurrent(),
      );

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(4);
      expect(ctx.getWarehouseMap.execute).toHaveBeenCalledTimes(1);

      expect(createSimulation).toHaveBeenCalledTimes(1);

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.runner.start).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);

      expect(ctx.ids.next).toHaveBeenCalledTimes(4);
    });

    it('recovers a missing local runner without replacing the persisted execution', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      vi.mocked(createSimulation).mockClear();
      const identity = {
        warehouseId: running.warehouseId,
        id: running.id,
        executionId: running.executionId,
        ownerInstanceId: running.ownerInstanceId,
      };

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        status: 'running',
      });
      expect(ctx.runner.isRunning).toHaveBeenCalledExactlyOnceWith(identity);
      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        'id-1',
        running,
        running,
      );
      expect(ctx.runner.start).toHaveBeenCalledExactlyOnceWith(identity);
      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(createSimulation).not.toHaveBeenCalled();
      expect(ctx.ids.next).toHaveBeenCalledTimes(1);
      const calls = [
        ctx.store.hasActiveHeartbeat.mock.invocationCallOrder[0],
        ctx.runner.isRunning.mock.invocationCallOrder[0],
        ctx.store.compareAndSet.mock.invocationCallOrder[0],
        ctx.runner.start.mock.invocationCallOrder[0],
        ctx.store.release.mock.invocationCallOrder[0],
      ];
      expect(calls.every((call) => call !== undefined)).toBe(true);
      expect(calls).toEqual([...calls].sort((a, b) => (a ?? 0) - (b ?? 0)));
    });

    it.each(['conflict', 'lock-lost'] as const)(
      'does not launch a missing local runner when repeated start CAS returns %s',
      async (reason) => {
        const running = makeRunningRun();
        const ctx = setup(running);
        ctx.store.compareAndSet.mockResolvedValue(reason);
        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationStateConflictError',
          warehouseId: WAREHOUSE_ID,
          reason,
        });
        expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
          WAREHOUSE_ID,
          'id-1',
          running,
          running,
        );
        expect(ctx.runner.start).not.toHaveBeenCalled();
        expect(ctx.getCurrent()).toBe(running);
        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.store.release).toHaveBeenCalledTimes(1);
      },
    );

    it('does not launch a missing local runner when recovery CAS fails', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      const error = new Error('Redis unavailable during repeated start');
      ctx.store.compareAndSet.mockRejectedValue(error);
      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });
      expect(ctx.store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE_ID,
        'id-1',
        running,
        running,
      );
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('does not take over a simulation owned by another instance', async () => {
      const running = makeRunningRun('api-instance-2');

      vi.mocked(createSimulation).mockClear();

      const ctx = setup(running);

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: running.id,
        status: 'running',
      });

      expect(ctx.getCurrent()).toBe(running);
      expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, running);

      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(createSimulation).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.ids.next).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('rejects start when the simulation is in error status', async () => {
      const failed = makeErrorRun();
      const ctx = setup(failed);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationInvalidTransitionError',
        warehouseId: WAREHOUSE_ID,
        command: 'start',
        status: 'error',
      });

      expect(ctx.getCurrent()).toBe(failed);

      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('heartbeat lifecycle', () => {
    it.each([OWNER_INSTANCE_ID, 'api-instance-2'])(
      'interrupts an expired execution owned by %s before start',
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
          command: 'start',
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
        expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
        expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');

        const calls = [
          ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[0],
          ctx.store.tryAcquire.mock.invocationCallOrder[0],
          ctx.warehouseLockEnter.mock.invocationCallOrder[0],
          ctx.warehouseAccess.requireOwner.mock.invocationCallOrder[1],
          ctx.store.get.mock.invocationCallOrder[0],
          ctx.store.hasActiveHeartbeat.mock.invocationCallOrder[0],
          ctx.store.compareAndSet.mock.invocationCallOrder[0],
          ctx.warehouseLockExit.mock.invocationCallOrder[0],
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
      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.start.store_failure', {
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
        command: 'start',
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
    it('rejects start when the warehouse is not found', async () => {
      const ctx = setup();

      const error = new WarehouseNotFoundError({
        warehouseId: WAREHOUSE_ID,
      });

      ctx.warehouseAccess.requireOwner.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.store.tryAcquire).not.toHaveBeenCalled();
      expect(ctx.store.get).not.toHaveBeenCalled();

      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();
      expect(ctx.ids.next).not.toHaveBeenCalled();
    });

    it('checks owner permissions even for an already running simulation', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);

      const error = new WarehouseForbiddenError();

      ctx.warehouseAccess.requireOwner.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBe(running);

      expect(ctx.store.tryAcquire).not.toHaveBeenCalled();
      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();
    });

    it.each(['idle', 'paused', 'running'] as const)(
      'rejects start from %s when the warehouse disappears before the PostgreSQL lock',
      async (status) => {
        const initial =
          status === 'idle' ? null : status === 'paused' ? makePausedRun() : makeRunningRun();

        const ctx = setup(initial);

        vi.mocked(createSimulation).mockClear();

        const error = new WarehouseNotFoundError({
          warehouseId: WAREHOUSE_ID,
        });

        ctx.warehouseLockEnter.mockRejectedValueOnce(error);

        await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

        expect(ctx.getCurrent()).toBe(initial);

        expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(1);

        expect(ctx.store.tryAcquire).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');

        expect(ctx.warehouseLockEnter).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID);

        expect(ctx.warehouseLockExit).not.toHaveBeenCalled();

        expect(ctx.store.get).not.toHaveBeenCalled();
        expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
        expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
        expect(createSimulation).not.toHaveBeenCalled();
        expect(ctx.runner.start).not.toHaveBeenCalled();
        expect(ctx.runner.stop).not.toHaveBeenCalled();

        expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      },
    );

    it('rechecks ownership after acquiring both locks', async () => {
      const paused = makePausedRun();
      const ctx = setup(paused);

      vi.mocked(createSimulation).mockClear();

      const error = new WarehouseForbiddenError();

      ctx.warehouseAccess.requireOwner
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBe(paused);

      expect(ctx.warehouseAccess.requireOwner).toHaveBeenCalledTimes(2);

      expect(ctx.warehouseLockEnter).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID);

      expect(ctx.warehouseLockExit).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID);

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(createSimulation).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
    });
  });

  describe('initialization failures', () => {
    it('preserves a warehouse map error and releases the lock', async () => {
      const ctx = setup();

      const error = new WarehouseMapNotFoundError({
        warehouseId: WAREHOUSE_ID,
      });

      ctx.getWarehouseMap.execute.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBeNull();

      expect(createSimulation).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
    });

    it('rejects a map containing a fully blocked station', async () => {
      const ctx = setup();

      const snapshot: WarehouseMapSnapshot = {
        ...makeSnapshot(),

        robots: [],

        obstacles: [
          { x: 2, y: 1 },
          { x: 3, y: 2 },
          { x: 2, y: 3 },
          { x: 1, y: 2 },
        ],

        stations: [
          {
            id: 'station-1',
            name: 'Blocked station',
            x: 2,
            y: 2,
          },
        ],
      };

      ctx.getWarehouseMap.execute.mockResolvedValue({
        snapshot,
        version: 1,
      });

      await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(
        SimulationInitializationError,
      );

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.start.initialization_failed', {
        warehouseId: WAREHOUSE_ID,
        codes: expect.stringContaining('INVALID_SERVICE_CELL'),
      });

      expect(ctx.ids.next).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('does not classify an unexpected engine exception as an invalid map or store failure', async () => {
      const ctx = setup();

      const error = new Error('Unexpected engine failure');

      vi.mocked(createSimulation).mockImplementationOnce(() => {
        throw error;
      });

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('lock and store failures', () => {
    it('rejects start after the lock waiting timeout', async () => {
      const ctx = setup();

      ctx.store.tryAcquire.mockResolvedValue(false);

      const promise = ctx.useCase.execute(INPUT);

      const rejection = expect(promise).rejects.toBeInstanceOf(SimulationBusyError);

      await vi.advanceTimersByTimeAsync(10_000);

      await rejection;

      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(100);

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.get).not.toHaveBeenCalled();
      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();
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

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.release).not.toHaveBeenCalled();
    });

    it('wraps a store read failure and releases the lock', async () => {
      const ctx = setup();

      const error = new Error('Redis read failed');

      ctx.store.get.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.start.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'read',
      });

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('preserves an existing store unavailable error', async () => {
      const ctx = setup();

      const error = new SimulationStoreUnavailableError();

      ctx.store.get.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('does not treat a corrupt stored state as idle', async () => {
      const ctx = setup();

      const error = new SimulationStateCorruptError();

      ctx.store.get.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toBe(error);

      expect(ctx.getWarehouseMap.execute).not.toHaveBeenCalled();
      expect(createSimulation).not.toHaveBeenCalled();

      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();
      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.logger.error).toHaveBeenCalledWith('simulation.start.state_corrupt', {
        warehouseId: WAREHOUSE_ID,
        operation: 'read',
      });

      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('CAS failures', () => {
    it.each(['conflict', 'lock-lost'] as const)(
      'rejects start without retrying CAS when result is %s',
      async (reason) => {
        const ctx = setup();

        ctx.store.compareAndSet.mockResolvedValue(reason);

        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationStateConflictError',
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.getCurrent()).toBeNull();

        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.store.get).toHaveBeenCalledTimes(1);
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);

        expect(ctx.runner.start).not.toHaveBeenCalled();

        expect(ctx.store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'id-1');
      },
    );

    it('preserves the write error when CAS was not applied', async () => {
      const ctx = setup();

      const error = new Error('Redis write failed');

      ctx.store.compareAndSet.mockRejectedValue(error);

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(2);
      expect(ctx.store.get).toHaveBeenCalledTimes(2);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);

      expect(ctx.runner.start).not.toHaveBeenCalled();

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.start.store_failure', {
        warehouseId: WAREHOUSE_ID,
        operation: 'write',
      });

      expect(ctx.store.release).toHaveBeenNthCalledWith(1, WAREHOUSE_ID, 'id-1');

      expect(ctx.store.release).toHaveBeenNthCalledWith(2, WAREHOUSE_ID, 'id-4');
    });

    it('recovers and starts the runner when CAS was applied but its response was lost', async () => {
      const ctx = setup();

      const error = new Error('Redis response timeout');

      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);

          throw error;
        },
      );

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: 'id-2',
        status: 'running',
      });

      expect(ctx.getCurrent()).toMatchObject({
        id: 'id-2',
        status: 'running',
        executionId: 'id-3',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });

      expect(ctx.runner.start).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: 'id-2',
        executionId: 'id-3',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });

      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(2);
      expect(ctx.store.get).toHaveBeenCalledTimes(2);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);

      expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
        2,
        WAREHOUSE_ID,
        'id-4',
        ctx.getCurrent(),
        ctx.getCurrent(),
      );
    });
    it('does not restart an execution already recovered before ambiguous CAS recovery', async () => {
      const ctx = setup();
      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);
          throw new Error('Redis response timeout');
        },
      );
      ctx.store.get.mockResolvedValueOnce(null).mockImplementationOnce(async () => {
        const current = ctx.getCurrent();
        if (!current || current.status !== 'running')
          throw new Error('Expected running simulation');
        // Model another local request having recovered the execution before this read.
        ctx.runner.start({
          warehouseId: current.warehouseId,
          id: current.id,
          executionId: current.executionId,
          ownerInstanceId: current.ownerInstanceId,
        });
        return current;
      });
      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: 'id-2',
        status: 'running',
      });
      expect(ctx.runner.start).toHaveBeenCalledTimes(1);
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });

    it('interrupts the attempted execution if its heartbeat expires before recovery', async () => {
      const ctx = setup();
      ctx.store.hasActiveHeartbeat.mockResolvedValue(false);
      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);
          throw new Error('Redis response timeout');
        },
      );

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationInvalidTransitionError',
        command: 'start',
        status: 'interrupted',
      });

      const attempted = ctx.store.compareAndSet.mock.calls[0]?.[3];
      if (!attempted || attempted.status !== 'running') {
        throw new Error('Expected attempted running simulation');
      }
      const interrupted = {
        id: attempted.id,
        warehouseId: attempted.warehouseId,
        status: 'interrupted',
        state: attempted.state,
      };
      expect(ctx.getCurrent()).toEqual(interrupted);
      expect(ctx.store.hasActiveHeartbeat).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, attempted);
      expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
        2,
        WAREHOUSE_ID,
        'id-4',
        attempted,
        interrupted,
      );
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.runner.stop).not.toHaveBeenCalled();
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });

    it('does not recover a simulation stopped before recovery', async () => {
      const ctx = setup();

      const error = new Error('Redis response timeout');

      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);

          throw error;
        },
      );

      ctx.store.get.mockResolvedValueOnce(null).mockImplementationOnce(async () => {
        ctx.setCurrent(null);

        return null;
      });

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toBeNull();

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });
    it('does not recover a superseded execution', async () => {
      const ctx = setup();

      const error = new Error('Redis response timeout');

      const replacement = makeRunningRun('api-instance-2');

      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);

          throw error;
        },
      );

      ctx.store.get.mockResolvedValueOnce(null).mockImplementationOnce(async () => {
        ctx.setCurrent(replacement);

        return replacement;
      });

      await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError: error,
      });

      expect(ctx.getCurrent()).toEqual(replacement);

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);
    });
    it.each(['conflict', 'lock-lost'] as const)(
      'does not start the runner when recovery CAS returns %s',
      async (reason) => {
        const ctx = setup();

        ctx.store.compareAndSet
          .mockImplementationOnce(async (_warehouseId, _token, _expected, next) => {
            ctx.setCurrent(next);

            throw new Error('Redis response timeout');
          })
          .mockResolvedValueOnce(reason);

        await expect(ctx.useCase.execute(INPUT)).rejects.toMatchObject({
          name: 'SimulationStateConflictError',
          warehouseId: WAREHOUSE_ID,
          reason,
        });

        expect(ctx.runner.start).not.toHaveBeenCalled();
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
        expect(ctx.store.release).toHaveBeenCalledTimes(2);
      },
    );

    it('recovers a local execution on repeated start after recovery failed', async () => {
      const ctx = setup();

      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);

          throw new Error('Redis response timeout');
        },
      );

      ctx.store.get
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce(new Error('Redis unavailable during recovery'));

      // The initial Start fails.
      await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(
        SimulationStoreUnavailableError,
      );

      expect(ctx.runner.start).not.toHaveBeenCalled();

      const committed = ctx.getCurrent();

      expect(committed).toMatchObject({
        id: 'id-2',
        status: 'running',
        executionId: 'id-3',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });

      // Redis is available again. Repeat Start.
      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: 'id-2',
        status: 'running',
      });

      expect(ctx.runner.start).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        id: 'id-2',
        executionId: 'id-3',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });

      expect(ctx.getCurrent()).toEqual(committed);

      expect(ctx.getWarehouseMap.execute).toHaveBeenCalledTimes(1);
      expect(createSimulation).toHaveBeenCalledTimes(1);
    });
  });

  describe('runner and release failures', () => {
    it.each(['idle', 'paused'] as const)(
      'rolls back a failed start from %s and allows retry',
      async (status) => {
        const previous = status === 'paused' ? makePausedRun() : null;
        const ctx = setup(previous);
        ctx.runner.start.mockImplementationOnce(() => {
          throw new Error('Runner start failed');
        });

        await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(SimulationRunnerStartError);
        const attempted = ctx.store.compareAndSet.mock.calls[0]?.[3];
        if (!attempted || attempted.status !== 'running')
          throw new Error('Expected running attempt');
        const identity = {
          warehouseId: attempted.warehouseId,
          id: attempted.id,
          executionId: attempted.executionId,
          ownerInstanceId: attempted.ownerInstanceId,
        };
        expect(ctx.runner.stop).toHaveBeenCalledExactlyOnceWith(identity);
        expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
          2,
          WAREHOUSE_ID,
          'id-1',
          attempted,
          previous,
        );
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
        expect(ctx.getCurrent()).toEqual(previous);
        expect(ctx.logger.error).toHaveBeenCalledWith('simulation.start.runner_failed', {
          warehouseId: WAREHOUSE_ID,
          runId: attempted.id,
          executionId: attempted.executionId,
          ownerInstanceId: OWNER_INSTANCE_ID,
        });
        expect(ctx.runner.stop.mock.invocationCallOrder[0]).toBeLessThan(
          ctx.store.compareAndSet.mock.invocationCallOrder[1]!,
        );
        expect(ctx.store.compareAndSet.mock.invocationCallOrder[1]).toBeLessThan(
          ctx.store.release.mock.invocationCallOrder[0]!,
        );
        expect(ctx.store.release).toHaveBeenCalledTimes(1);
        await expect(ctx.useCase.execute(INPUT)).resolves.toMatchObject({ status: 'running' });
        expect(ctx.getCurrent()).toMatchObject({
          status: 'running',
          executionId: expect.not.stringMatching(new RegExp(`^${attempted.executionId}$`)),
        });
        if (previous) expect(ctx.getCurrent()?.state).toEqual(previous.state);
      },
    );

    it.each(['idle', 'paused'] as const)(
      'rolls back an ambiguous start from %s when recovered runner fails',
      async (status) => {
        const previous = status === 'paused' ? makePausedRun() : null;
        const ctx = setup(previous);
        ctx.store.compareAndSet.mockImplementationOnce(
          async (_warehouseId, _token, _expected, next) => {
            ctx.setCurrent(next);
            throw new Error('Redis response lost');
          },
        );
        ctx.runner.start.mockImplementationOnce(() => {
          throw new Error('Runner start failed');
        });
        await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(SimulationRunnerStartError);
        const attempted = ctx.store.compareAndSet.mock.calls[0]?.[3];
        expect(ctx.getCurrent()).toEqual(previous);
        expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
          3,
          WAREHOUSE_ID,
          status === 'paused' ? 'id-3' : 'id-4',
          attempted,
          previous,
        );
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(3);
        expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
        expect(ctx.store.release).toHaveBeenCalledTimes(2);
      },
    );

    it('preserves the last state in error when a missing runner fails to start', async () => {
      const running = makeRunningRun();
      const ctx = setup(running);
      ctx.runner.start.mockImplementationOnce(() => {
        throw new Error('Runner start failed');
      });
      await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(SimulationRunnerStartError);
      const failed = ctx.getCurrent();
      expect(failed).toEqual({
        id: running.id,
        warehouseId: WAREHOUSE_ID,
        status: 'error',
        state: running.state,
        error: {
          code: 'RUNNER_START_FAILED',
          message: expect.any(String),
          tick: running.state.tick + 1,
        },
      });
      expect(ctx.store.compareAndSet).toHaveBeenNthCalledWith(
        2,
        WAREHOUSE_ID,
        'id-1',
        running,
        failed,
      );
      expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
      expect(ctx.store.release).toHaveBeenCalledTimes(1);
    });

    it('does not roll back progress made before ambiguous recovery', async () => {
      const ctx = setup();
      ctx.store.compareAndSet.mockImplementationOnce(
        async (_warehouseId, _token, _expected, next) => {
          ctx.setCurrent(next);
          throw new Error('Redis response lost');
        },
      );
      let advanced: RunningSimulationRun | undefined;
      ctx.store.get.mockResolvedValueOnce(null).mockImplementationOnce(async () => {
        const run = ctx.getCurrent();
        if (!run || run.status !== 'running') throw new Error('Expected running attempt');
        const result = step(run.state);
        if (!result.success) throw new Error('Expected successful tick');
        advanced = { ...run, state: result.state };
        ctx.setCurrent(advanced);
        return advanced;
      });
      ctx.runner.start.mockImplementationOnce(() => {
        throw new Error('Runner start failed');
      });
      await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(SimulationRunnerStartError);
      expect(advanced).toBeDefined();
      expect(ctx.getCurrent()).toMatchObject({
        status: 'error',
        state: advanced?.state,
        error: { code: 'RUNNER_START_FAILED' },
      });
      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(3);
    });

    it.each(['conflict', 'lock-lost'] as const)(
      'does not retry compensation after %s',
      async (reason) => {
        const ctx = setup();
        ctx.runner.start.mockImplementationOnce(() => {
          throw new Error('Runner start failed');
        });
        ctx.store.compareAndSet
          .mockImplementationOnce(ctx.store.compareAndSet.getMockImplementation()!)
          .mockResolvedValueOnce(reason);

        await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(SimulationRunnerStartError);
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
        expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
        expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(1);
        expect(ctx.getCurrent()).toMatchObject({ status: 'running' });
        expect(ctx.store.release).toHaveBeenCalledTimes(1);
      },
    );

    it.each([false, true])(
      'does not retry compensation after a Redis failure (applied=%s)',
      async (applied) => {
        const ctx = setup();
        ctx.runner.start.mockImplementationOnce(() => {
          throw new Error('Runner start failed');
        });
        const original = ctx.store.compareAndSet.getMockImplementation()!;
        ctx.store.compareAndSet
          .mockImplementationOnce(original)
          .mockImplementationOnce(async (_warehouseId, _token, _expected, next) => {
            if (applied) ctx.setCurrent(next);
            throw new Error('Redis compensation response lost');
          });
        await expect(ctx.useCase.execute(INPUT)).rejects.toBeInstanceOf(SimulationRunnerStartError);
        expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(2);
        expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
        expect(ctx.store.release).toHaveBeenCalledTimes(1);
        if (applied) expect(ctx.getCurrent()).toBeNull();
        else expect(ctx.getCurrent()).toMatchObject({ status: 'running' });
      },
    );

    it('preserves a successful start when lock release fails', async () => {
      const ctx = setup();

      ctx.store.release.mockRejectedValue(new Error('Redis release failed'));

      await expect(ctx.useCase.execute(INPUT)).resolves.toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: 'id-2',
        status: 'running',
      });

      expect(ctx.getCurrent()).toMatchObject({
        status: 'running',
        id: 'id-2',
      });

      expect(ctx.runner.start).toHaveBeenCalledTimes(1);

      expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.lock.release_failed', {
        warehouseId: WAREHOUSE_ID,
      });
    });
  });

  describe('concurrent commands', () => {
    it('creates only one run when two instances start the same warehouse concurrently', async () => {
      const ctx = setup();

      const secondRunner = makeRunner();

      const secondUseCase = ctx.createUseCase('api-instance-2', secondRunner);

      let resolveMap!: (result: GetWarehouseMapResult) => void;

      const pendingMap = new Promise<GetWarehouseMapResult>((resolve) => {
        resolveMap = resolve;
      });

      ctx.getWarehouseMap.execute.mockReturnValueOnce(pendingMap);

      const first = ctx.useCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

      expect(ctx.getWarehouseMap.execute).toHaveBeenCalledTimes(1);
      expect(ctx.store.compareAndSet).not.toHaveBeenCalled();

      const second = secondUseCase.execute(INPUT);

      await vi.advanceTimersByTimeAsync(0);

      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(2);
      expect(ctx.store.get).toHaveBeenCalledTimes(1);

      expect(ctx.runner.start).not.toHaveBeenCalled();
      expect(secondRunner.start).not.toHaveBeenCalled();

      resolveMap(makeMapResult());

      const firstResult = await first;

      await vi.advanceTimersByTimeAsync(100);

      const secondResult = await second;

      expect(secondResult).toEqual(firstResult);

      expect(ctx.getWarehouseMap.execute).toHaveBeenCalledTimes(1);
      expect(createSimulation).toHaveBeenCalledTimes(1);

      expect(ctx.store.compareAndSet).toHaveBeenCalledTimes(1);

      expect(ctx.runner.start).toHaveBeenCalledTimes(1);
      expect(secondRunner.start).not.toHaveBeenCalled();

      expect(ctx.store.get).toHaveBeenCalledTimes(2);
      expect(ctx.store.tryAcquire).toHaveBeenCalledTimes(3);
      expect(ctx.store.release).toHaveBeenCalledTimes(2);

      expect(ctx.getCurrent()).toMatchObject({
        status: 'running',
        ownerInstanceId: OWNER_INSTANCE_ID,
      });
    });
  });
});
