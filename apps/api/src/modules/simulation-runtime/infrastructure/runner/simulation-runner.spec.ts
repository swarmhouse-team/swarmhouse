import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSimulation, step, type StepResult } from '@robots/simulation';

import { createRecordingLogger } from '../../../../common/testing/create-recording-logger';
import { scriptedIds } from '../../../../common/testing/scripted-ids';

import { SimulationStateCorruptError } from '../../application/errors/simulation-state-corrupt.error';
import { SimulationStoreUnavailableError } from '../../application/errors/simulation-store-unavailable.error';
import {
  SimulationStateStore,
  type SimulationRunIdentity,
  type SimulationStateWriteResult,
} from '../../application/ports/simulation-state.store';
import type { RunningSimulationRun, SimulationRun } from '../../domain/simulation-run';

import type { SimulationExecution } from '../../application/ports/simulation-runner.port';

import { SimulationRunner } from './simulation-runner';

vi.mock('@robots/simulation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@robots/simulation')>();

  return {
    ...actual,
    step: vi.fn(actual.step),
  };
});

const INTERVAL = 1_000;
const LOCK_RETRY = 100;
const STORE_RETRY = 1_000;
const OWNER = 'instance-a';
const WAREHOUSE = 'warehouse-1';
const OTHER_WAREHOUSE = 'warehouse-2';

function makeRun(overrides: Partial<RunningSimulationRun> = {}): RunningSimulationRun {
  const result = createSimulation({
    config: { cargoHandlingTicks: 3, maxSearchTicks: 30 },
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
    throw new Error('Failed to create test simulation');
  }

  return {
    id: 'run-1',
    warehouseId: WAREHOUSE,
    status: 'running',
    executionId: 'execution-1',
    ownerInstanceId: OWNER,
    state: result.state,
    ...overrides,
  };
}

function execution(run: RunningSimulationRun): SimulationExecution {
  return {
    warehouseId: run.warehouseId,
    id: run.id,
    executionId: run.executionId,
    ownerInstanceId: run.ownerInstanceId,
  };
}

function paused(run: RunningSimulationRun): SimulationRun {
  return {
    id: run.id,
    warehouseId: run.warehouseId,
    status: 'paused',
    state: run.state,
  };
}

function matchesIdentity(
  current: SimulationRun | undefined,
  expected: SimulationRunIdentity | null,
): boolean {
  if (expected === null) {
    return current === undefined;
  }

  if (!current || current.id !== expected.id || current.status !== expected.status) {
    return false;
  }

  if (expected.status === 'running') {
    return (
      current.status === 'running' &&
      current.executionId === expected.executionId &&
      current.ownerInstanceId === expected.ownerInstanceId
    );
  }

  return true;
}

/** In-memory test double of the store protocol, not a Redis integration test. */
class FakeStore extends SimulationStateStore {
  readonly runs = new Map<string, SimulationRun>();
  readonly locks = new Map<string, string>();

  readonly get = vi.fn((warehouseId: string): Promise<SimulationRun | null> =>
    Promise.resolve(this.runs.get(warehouseId) ?? null),
  );

  hasActiveHeartbeat = vi.fn<SimulationStateStore['hasActiveHeartbeat']>().mockResolvedValue(true);

  resetCorruptState = vi
    .fn<SimulationStateStore['resetCorruptState']>()
    .mockResolvedValue('conflict');

  readonly tryAcquire = vi.fn((warehouseId: string, token: string): Promise<boolean> => {
    if (this.locks.has(warehouseId)) {
      return Promise.resolve(false);
    }

    this.locks.set(warehouseId, token);
    return Promise.resolve(true);
  });

  readonly release = vi.fn((warehouseId: string, token: string): Promise<boolean> => {
    if (this.locks.get(warehouseId) !== token) {
      return Promise.resolve(false);
    }

    this.locks.delete(warehouseId);
    return Promise.resolve(true);
  });

  readonly compareAndSet = vi.fn(
    (
      warehouseId: string,
      token: string,
      expected: SimulationRunIdentity | null,
      next: SimulationRun | null,
    ): Promise<SimulationStateWriteResult> => {
      if (this.locks.get(warehouseId) !== token) {
        return Promise.resolve('lock-lost');
      }

      if (!matchesIdentity(this.runs.get(warehouseId), expected)) {
        return Promise.resolve('conflict');
      }

      if (next === null) {
        this.runs.delete(warehouseId);
      } else {
        this.runs.set(warehouseId, next);
      }

      return Promise.resolve('applied');
    },
  );
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function advance(ms: number): Promise<void> {
  return vi.advanceTimersByTimeAsync(ms).then(() => undefined);
}

describe('SimulationRunner', () => {
  let store: FakeStore;
  let runner: SimulationRunner;
  let run: RunningSimulationRun;
  let recording: ReturnType<typeof createRecordingLogger>;

  const engineStep = vi.mocked(step);

  beforeEach(async () => {
    const actual = await vi.importActual<typeof import('@robots/simulation')>('@robots/simulation');
    engineStep.mockReset();
    engineStep.mockImplementation(actual.step);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });

    store = new FakeStore();
    recording = createRecordingLogger();
    run = makeRun();
    store.runs.set(WAREHOUSE, run);

    const ids = scriptedIds(
      Array.from(
        { length: 100 },
        (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      ),
    );

    runner = new SimulationRunner(store, ids, recording.logger, OWNER, INTERVAL);
  });

  afterEach(() => {
    runner.onModuleDestroy();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe('local execution presence', () => {
    it('returns false before start', () => {
      expect(runner.isRunning(execution(run))).toBe(false);
    });

    it('returns true for a matching local execution without side effects', () => {
      runner.start(execution(run));
      expect(runner.isRunning(execution(run))).toBe(true);
      expect(runner.isRunning(execution(run))).toBe(true);
      expect(vi.getTimerCount()).toBe(1);
      expect(store.get).not.toHaveBeenCalled();
      expect(store.tryAcquire).not.toHaveBeenCalled();
      expect(store.hasActiveHeartbeat).not.toHaveBeenCalled();
      expect(store.compareAndSet).not.toHaveBeenCalled();
      expect(store.release).not.toHaveBeenCalled();
      expect(engineStep).not.toHaveBeenCalled();
    });

    it.each(['warehouseId', 'id', 'executionId', 'ownerInstanceId'] as const)(
      'returns false when %s differs',
      (field) => {
        runner.start(execution(run));
        expect(runner.isRunning({ ...execution(run), [field]: 'different' })).toBe(false);
        expect(runner.isRunning(execution(run))).toBe(true);
      },
    );

    it('returns false after stop', () => {
      runner.start(execution(run));
      runner.stop(execution(run));
      expect(runner.isRunning(execution(run))).toBe(false);
    });

    it('recognizes only the replacement execution', () => {
      const resumed = makeRun({ executionId: 'execution-2' });
      runner.start(execution(run));
      runner.start(execution(resumed));
      expect(runner.isRunning(execution(run))).toBe(false);
      expect(runner.isRunning(execution(resumed))).toBe(true);
    });

    it('returns true while a tick is in flight without a scheduled timer', async () => {
      const pending = deferred<SimulationRun | null>();
      store.get.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);
      expect(store.get).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      try {
        expect(runner.isRunning(execution(run))).toBe(true);
      } finally {
        pending.resolve(run);
        await advance(0);
      }
    });

    it('returns false after module destruction', () => {
      runner.start(execution(run));
      runner.onModuleDestroy();
      expect(runner.isRunning(execution(run))).toBe(false);
    });

    it('returns false after interruption caused by expired heartbeat', async () => {
      store.hasActiveHeartbeat.mockResolvedValue(false);
      runner.start(execution(run));
      await advance(INTERVAL);
      expect(store.runs.get(WAREHOUSE)?.status).toBe('interrupted');
      expect(runner.isRunning(execution(run))).toBe(false);
    });
  });

  describe('timers and local executions', () => {
    it('does not execute without start', async () => {
      await advance(5_000);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.tryAcquire).not.toHaveBeenCalled();
    });

    it('executes the first tick only after the configured interval', async () => {
      runner.start(execution(run));

      await advance(INTERVAL - 1);
      expect(engineStep).not.toHaveBeenCalled();

      await advance(1);
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(engineStep).toHaveBeenCalledWith(run.state);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);
      expect(store.locks.has(WAREHOUSE)).toBe(false);
    });

    it('does not create duplicate timers for the same execution', async () => {
      runner.start(execution(run));
      runner.start(execution(run));

      expect(vi.getTimerCount()).toBe(1);
      await advance(INTERVAL * 3);

      expect(engineStep).toHaveBeenCalledTimes(3);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(3);
      expect(vi.getTimerCount()).toBe(1);
    });

    it('rejects an execution belonging to another instance', () => {
      expect(() => runner.start({ ...execution(run), ownerInstanceId: 'instance-b' })).toThrow();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('rejects invalid timer intervals', () => {
      for (const interval of [0, -1, 0.5, NaN, Infinity, 2_147_483_648]) {
        expect(
          () => new SimulationRunner(store, scriptedIds([]), recording.logger, OWNER, interval),
        ).toThrow('Invalid simulation tick interval');
      }
    });

    it('cancels the timer for the matching execution', async () => {
      runner.start(execution(run));
      runner.stop(execution(run));
      runner.stop(execution(run));

      expect(vi.getTimerCount()).toBe(0);
      await advance(INTERVAL * 3);
      expect(engineStep).not.toHaveBeenCalled();
    });

    it('does not cancel the new execution when an old stop arrives', async () => {
      runner.start(execution(run));

      const resumed = makeRun({ executionId: 'execution-2' });
      store.runs.set(WAREHOUSE, resumed);
      runner.start(execution(resumed));
      runner.stop(execution(run));

      expect(vi.getTimerCount()).toBe(1);
      await advance(INTERVAL);
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(store.runs.get(WAREHOUSE)).toMatchObject({
        executionId: 'execution-2',
        state: { tick: 1 },
      });
    });

    it('runs independent warehouse timers and cancels only the requested warehouse', async () => {
      const other = makeRun({ warehouseId: OTHER_WAREHOUSE, id: 'run-2' });
      store.runs.set(OTHER_WAREHOUSE, other);
      runner.start(execution(run));
      runner.start(execution(other));

      await advance(INTERVAL);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);
      expect(store.runs.get(OTHER_WAREHOUSE)?.state.tick).toBe(1);

      runner.stop(execution(run));
      await advance(INTERVAL);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);
      expect(store.runs.get(OTHER_WAREHOUSE)?.state.tick).toBe(2);
    });

    it('clears all timers on module destroy and rejects later starts', async () => {
      const other = makeRun({ warehouseId: OTHER_WAREHOUSE, id: 'run-2' });
      runner.start(execution(run));
      runner.start(execution(other));
      runner.onModuleDestroy();

      expect(vi.getTimerCount()).toBe(0);
      expect(() => runner.start(execution(run))).toThrow('Simulation runner is destroyed');
      await advance(INTERVAL * 3);
      expect(engineStep).not.toHaveBeenCalled();
    });
  });

  describe('tick protocol', () => {
    it('acquires, reads, checks heartbeat, steps, writes and releases in order with the same token', async () => {
      runner.start(execution(run));
      await advance(INTERVAL);

      const token = store.tryAcquire.mock.calls[0]?.[1];
      expect(typeof token).toBe('string');
      expect(store.get).toHaveBeenCalledTimes(1);
      expect(store.get).toHaveBeenCalledWith(WAREHOUSE);
      expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(1);
      expect(store.hasActiveHeartbeat).toHaveBeenCalledWith(WAREHOUSE, run);
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.compareAndSet).toHaveBeenCalledWith(
        WAREHOUSE,
        token,
        run,
        expect.objectContaining({ status: 'running', state: expect.objectContaining({ tick: 1 }) }),
      );
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(store.release).toHaveBeenCalledWith(WAREHOUSE, token);

      const order = [
        store.tryAcquire.mock.invocationCallOrder[0],
        store.get.mock.invocationCallOrder[0],
        store.hasActiveHeartbeat.mock.invocationCallOrder[0],
        engineStep.mock.invocationCallOrder[0],
        store.compareAndSet.mock.invocationCallOrder[0],
        store.release.mock.invocationCallOrder[0],
      ];
      expect(order).toEqual([...order].sort((a, b) => Number(a) - Number(b)));
    });

    it('reads the latest persisted state rather than keeping a local state copy', async () => {
      runner.start(execution(run));
      await advance(INTERVAL);

      const latest = makeRun({ state: { ...run.state, tick: 7 } });
      store.runs.set(WAREHOUSE, latest);
      await advance(INTERVAL);

      expect(engineStep).toHaveBeenNthCalledWith(2, latest.state);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(8);
      const tokens = store.tryAcquire.mock.calls.map(([, token]) => token);
      expect(new Set(tokens).size).toBe(2);
    });

    it('compensates for operation duration when scheduling the next tick', async () => {
      const pending = deferred<SimulationRun | null>();
      store.get.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));

      await advance(INTERVAL);
      await advance(400);
      expect(engineStep).not.toHaveBeenCalled();
      pending.resolve(run);
      await advance(0);
      expect(engineStep).toHaveBeenCalledTimes(1);

      await advance(599);
      expect(engineStep).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(engineStep).toHaveBeenCalledTimes(2);
    });

    it('does not overlap operations or accumulate missed ticks while a write is pending', async () => {
      const pending = deferred<SimulationStateWriteResult>();
      store.compareAndSet.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));

      await advance(INTERVAL);
      await advance(INTERVAL * 5);
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(store.release).not.toHaveBeenCalled();

      const next = store.compareAndSet.mock.calls[0]?.[3];
      if (!next) {
        throw new Error('Expected pending simulation write');
      }
      store.runs.set(WAREHOUSE, next);
      pending.resolve('applied');
      await advance(0);
      await advance(1);

      expect(engineStep).toHaveBeenCalledTimes(2);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(2);
      expect(store.release).toHaveBeenCalledTimes(2);
    });

    it('waits for lock release before scheduling another tick', async () => {
      const pending = deferred<boolean>();
      store.release.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);
      await advance(INTERVAL * 3);

      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);

      store.locks.delete(WAREHOUSE);
      pending.resolve(true);
      await advance(0);
      await advance(1);
      expect(engineStep).toHaveBeenCalledTimes(2);
    });
  });

  describe('heartbeat lifecycle', () => {
    it('interrupts the run without stepping when heartbeat has expired', async () => {
      store.hasActiveHeartbeat.mockResolvedValue(false);

      runner.start(execution(run));
      await advance(INTERVAL * 3);

      const interrupted = {
        id: run.id,
        warehouseId: run.warehouseId,
        status: 'interrupted',
        state: run.state,
      };

      const token = store.tryAcquire.mock.calls[0]?.[1];

      expect(store.hasActiveHeartbeat).toHaveBeenCalledExactlyOnceWith(WAREHOUSE, run);
      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).toHaveBeenCalledExactlyOnceWith(
        WAREHOUSE,
        token,
        run,
        interrupted,
      );
      expect(store.runs.get(WAREHOUSE)).toEqual(interrupted);
      expect(store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE, token);
      expect(store.locks.has(WAREHOUSE)).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('retries interruption with a fresh lock after losing the lock', async () => {
      store.hasActiveHeartbeat.mockResolvedValue(false);
      store.compareAndSet.mockResolvedValueOnce('lock-lost');

      runner.start(execution(run));
      await advance(INTERVAL);

      expect(store.runs.get(WAREHOUSE)).toEqual(run);
      expect(engineStep).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledTimes(1);

      await advance(LOCK_RETRY - 1);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);

      await advance(1);

      expect(store.tryAcquire).toHaveBeenCalledTimes(2);
      expect(store.get).toHaveBeenCalledTimes(2);
      expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(2);
      expect(store.compareAndSet).toHaveBeenCalledTimes(2);
      expect(engineStep).not.toHaveBeenCalled();

      const tokens = store.tryAcquire.mock.calls.map(([, token]) => token);
      expect(new Set(tokens).size).toBe(2);

      expect(store.runs.get(WAREHOUSE)).toEqual({
        id: run.id,
        warehouseId: run.warehouseId,
        status: 'interrupted',
        state: run.state,
      });

      expect(store.release).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stops without overwriting persisted state when interruption CAS conflicts', async () => {
      store.hasActiveHeartbeat.mockResolvedValue(false);
      store.compareAndSet.mockResolvedValueOnce('conflict');

      runner.start(execution(run));
      await advance(INTERVAL * 3);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.runs.get(WAREHOUSE)).toEqual(run);
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(['tick', 'engine-error'] as const)(
      'interrupts the run when heartbeat expires before committing %s',
      async (kind) => {
        store.hasActiveHeartbeat.mockResolvedValueOnce(true).mockResolvedValue(false);
        store.compareAndSet.mockResolvedValueOnce('conflict');

        if (kind === 'engine-error') {
          engineStep.mockReturnValueOnce({
            success: false,
            source: 'ORCHESTRATOR',
            errors: [],
          });
        }

        runner.start(execution(run));
        await advance(INTERVAL);

        expect(engineStep).toHaveBeenCalledTimes(1);
        expect(store.runs.get(WAREHOUSE)).toEqual(run);
        expect(store.compareAndSet).toHaveBeenCalledTimes(1);
        expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(2);
        expect(store.release).toHaveBeenCalledTimes(1);

        await advance(LOCK_RETRY - 1);
        expect(store.tryAcquire).toHaveBeenCalledTimes(1);
        await advance(1);

        expect(store.tryAcquire).toHaveBeenCalledTimes(2);
        expect(store.get).toHaveBeenCalledTimes(2);
        expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(3);
        expect(store.compareAndSet).toHaveBeenCalledTimes(2);
        expect(engineStep).toHaveBeenCalledTimes(1);

        const tokens = store.tryAcquire.mock.calls.map(([, token]) => token);
        expect(new Set(tokens).size).toBe(2);
        const interrupted = {
          id: run.id,
          warehouseId: run.warehouseId,
          status: 'interrupted',
          state: run.state,
        };
        expect(store.compareAndSet).toHaveBeenNthCalledWith(
          2,
          WAREHOUSE,
          tokens[1],
          run,
          interrupted,
        );
        expect(store.runs.get(WAREHOUSE)).toEqual(interrupted);
        expect(
          recording.logs.some((entry) => entry.event === 'simulation.runner.engine_error'),
        ).toBe(false);
        expect(store.release).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it('does not interrupt a newer execution after an expired heartbeat conflict', async () => {
      store.hasActiveHeartbeat.mockResolvedValueOnce(true).mockResolvedValue(false);
      store.compareAndSet.mockResolvedValueOnce('conflict');

      runner.start(execution(run));
      await advance(INTERVAL);
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(2);

      const resumed = makeRun({
        executionId: 'execution-2',
        ownerInstanceId: 'instance-b',
        state: { ...run.state, tick: 4 },
      });
      store.runs.set(WAREHOUSE, resumed);
      await advance(LOCK_RETRY);

      expect(store.tryAcquire).toHaveBeenCalledTimes(2);
      expect(store.get).toHaveBeenCalledTimes(2);
      expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(2);
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.runs.get(WAREHOUSE)).toEqual(resumed);
      expect(store.release).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not replay interruption when its CAS committed but the reply was lost', async () => {
      store.hasActiveHeartbeat.mockResolvedValue(false);
      store.compareAndSet.mockImplementationOnce((warehouseId, _token, _expected, next) => {
        if (!next) {
          throw new Error('Expected interrupted simulation state');
        }
        store.runs.set(warehouseId, next);
        return Promise.reject(new Error('Command timed out'));
      });

      runner.start(execution(run));
      await advance(INTERVAL);

      const interrupted = {
        id: run.id,
        warehouseId: run.warehouseId,
        status: 'interrupted',
        state: run.state,
      };
      expect(store.runs.get(WAREHOUSE)).toEqual(interrupted);
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.release).toHaveBeenCalledTimes(1);

      await advance(STORE_RETRY - 1);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);
      await advance(1);

      expect(store.tryAcquire).toHaveBeenCalledTimes(2);
      expect(store.get).toHaveBeenCalledTimes(2);
      expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(1);
      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.runs.get(WAREHOUSE)).toEqual(interrupted);
      expect(store.release).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each([true, false])(
      'does not step or write after cancellation during a pending heartbeat check (%s)',
      async (active) => {
        const pending = deferred<boolean>();
        store.hasActiveHeartbeat.mockReturnValueOnce(pending.promise);

        runner.start(execution(run));
        await advance(INTERVAL);

        expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(1);

        runner.stop(execution(run));

        pending.resolve(active);
        await advance(0);
        await advance(INTERVAL * 2);

        expect(engineStep).not.toHaveBeenCalled();
        expect(store.compareAndSet).not.toHaveBeenCalled();
        expect(store.runs.get(WAREHOUSE)).toEqual(run);
        expect(store.release).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
      },
    );
  });

  describe('stale executions and cancellation races', () => {
    it.each([
      'missing',
      'paused',
      'different-run',
      'different-execution',
      'different-owner',
    ] as const)('stops without stepping when persisted state is %s', async (kind) => {
      runner.start(execution(run));

      switch (kind) {
        case 'missing':
          store.runs.delete(WAREHOUSE);
          break;
        case 'paused':
          store.runs.set(WAREHOUSE, paused(run));
          break;
        case 'different-run':
          store.runs.set(WAREHOUSE, { ...run, id: 'run-2' });
          break;
        case 'different-execution':
          store.runs.set(WAREHOUSE, { ...run, executionId: 'execution-2' });
          break;
        case 'different-owner':
          store.runs.set(WAREHOUSE, { ...run, ownerInstanceId: 'instance-b' });
          break;
      }

      await advance(INTERVAL * 3);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('releases a lock acquired after the local execution was cancelled', async () => {
      const pending = deferred<boolean>();
      store.tryAcquire.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);
      runner.stop(execution(run));

      const token = store.tryAcquire.mock.calls[0]?.[1];
      if (!token) {
        throw new Error('Expected lock token');
      }
      store.locks.set(WAREHOUSE, token);
      pending.resolve(true);
      await advance(0);
      await advance(INTERVAL * 2);

      expect(store.get).not.toHaveBeenCalled();
      expect(engineStep).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(store.release).toHaveBeenCalledWith(WAREHOUSE, token);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not step or write if stopped during a pending read', async () => {
      const pending = deferred<SimulationRun | null>();
      store.get.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);
      runner.stop(execution(run));

      pending.resolve(run);
      await advance(0);
      await advance(INTERVAL * 2);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not let an old in-flight callback cancel or reschedule the resumed execution', async () => {
      const pending = deferred<SimulationRun | null>();
      store.get.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);

      runner.stop(execution(run));
      const resumed = makeRun({ executionId: 'execution-2', state: { ...run.state, tick: 4 } });
      store.runs.set(WAREHOUSE, resumed);
      runner.start(execution(resumed));

      pending.resolve(run);
      await advance(0);
      expect(engineStep).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(1);
      expect(store.release).toHaveBeenCalledTimes(1);

      await advance(INTERVAL);
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(engineStep).toHaveBeenCalledWith(resumed.state);
      expect(store.runs.get(WAREHOUSE)).toMatchObject({
        executionId: 'execution-2',
        state: { tick: 5 },
      });
      expect(vi.getTimerCount()).toBe(1);
    });

    it('stops the old owner and lets the new owner advance the shared state', async () => {
      const otherRunner = new SimulationRunner(
        store,
        scriptedIds(['10000000-0000-4000-8000-000000000001']),
        recording.logger,
        'instance-b',
        INTERVAL,
      );

      try {
        runner.start(execution(run));
        await advance(INTERVAL);

        const resumed = makeRun({
          executionId: 'execution-2',
          ownerInstanceId: 'instance-b',
          state: { ...run.state, tick: 1 },
        });
        store.runs.set(WAREHOUSE, resumed);
        otherRunner.start(execution(resumed));

        await advance(INTERVAL);

        expect(engineStep).toHaveBeenCalledTimes(2);
        expect(engineStep).toHaveBeenNthCalledWith(2, resumed.state);
        expect(store.runs.get(WAREHOUSE)).toMatchObject({
          ownerInstanceId: 'instance-b',
          executionId: 'execution-2',
          state: { tick: 2 },
        });
        expect(vi.getTimerCount()).toBe(1);
      } finally {
        otherRunner.onModuleDestroy();
      }
    });

    it('does not reschedule after local cancellation during a pending CAS', async () => {
      const pending = deferred<SimulationStateWriteResult>();
      store.compareAndSet.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);
      runner.stop(execution(run));

      // A sent CAS cannot be cancelled by clearing a local timer.
      // Actual Pause/Stop must change persisted state under the shared lock.
      pending.resolve('applied');
      await advance(0);
      await advance(INTERVAL * 3);

      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not restart a pending execution after module destruction', async () => {
      const pending = deferred<SimulationRun | null>();
      store.get.mockReturnValueOnce(pending.promise);
      runner.start(execution(run));
      await advance(INTERVAL);
      runner.onModuleDestroy();

      pending.resolve(run);
      await advance(0);
      await advance(INTERVAL * 3);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('lock and store failures', () => {
    it('retries a busy lock after 100 ms using a fresh token', async () => {
      store.tryAcquire.mockResolvedValueOnce(false);
      runner.start(execution(run));
      await advance(INTERVAL);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.get).not.toHaveBeenCalled();
      expect(store.release).not.toHaveBeenCalled();

      await advance(LOCK_RETRY - 1);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);
      await advance(1);

      expect(engineStep).toHaveBeenCalledTimes(1);
      const tokens = store.tryAcquire.mock.calls.map(([, token]) => token);
      expect(tokens).toHaveLength(2);
      expect(new Set(tokens).size).toBe(2);
    });

    it('re-reads current state and recalculates after losing the lock', async () => {
      store.compareAndSet.mockResolvedValueOnce('lock-lost');
      runner.start(execution(run));
      await advance(INTERVAL);

      expect(store.runs.get(WAREHOUSE)).toEqual(run);
      const latest = makeRun({ state: { ...run.state, tick: 8 } });
      store.runs.set(WAREHOUSE, latest);
      await advance(LOCK_RETRY);

      expect(engineStep).toHaveBeenNthCalledWith(2, latest.state);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(9);
      expect(store.release).toHaveBeenCalledTimes(2);
    });

    it('terminates the local cycle after a CAS conflict with an active heartbeat', async () => {
      store.compareAndSet.mockResolvedValueOnce('conflict');
      runner.start(execution(run));
      await advance(INTERVAL * 3);

      expect(store.hasActiveHeartbeat).toHaveBeenCalledTimes(2);
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(store.compareAndSet).toHaveBeenCalledTimes(1);
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(store.runs.get(WAREHOUSE)).toEqual(run);
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(['acquire', 'read', 'heartbeat', 'write'] as const)(
      'retries a temporary %s failure after 1000 ms',
      async (operation) => {
        const error = new SimulationStoreUnavailableError();
        switch (operation) {
          case 'acquire':
            store.tryAcquire.mockRejectedValueOnce(error);
            break;
          case 'read':
            store.get.mockRejectedValueOnce(error);
            break;
          case 'heartbeat':
            store.hasActiveHeartbeat.mockRejectedValueOnce(error);
            break;
          case 'write':
            store.compareAndSet.mockRejectedValueOnce(error);
            break;
        }

        runner.start(execution(run));
        await advance(INTERVAL);
        expect(store.runs.get(WAREHOUSE)).toEqual(run);
        if (operation === 'heartbeat') {
          expect(engineStep).not.toHaveBeenCalled();
          expect(store.compareAndSet).not.toHaveBeenCalled();
        }
        expect(store.release).toHaveBeenCalledTimes(operation === 'acquire' ? 0 : 1);
        expect(recording.logs).toContainEqual(
          expect.objectContaining({
            level: 'warn',
            event: 'simulation.runner.store_failure',
            context: expect.objectContaining({ operation }),
          }),
        );

        await advance(STORE_RETRY - 1);
        expect(store.tryAcquire).toHaveBeenCalledTimes(1);
        await advance(1);
        expect(store.tryAcquire).toHaveBeenCalledTimes(2);
        expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);
      },
    );

    it('does not replay a stale write when CAS committed but the reply was lost', async () => {
      store.compareAndSet.mockImplementationOnce((warehouseId, _token, _expected, next) => {
        if (!next) {
          throw new Error('Expected simulation state');
        }
        store.runs.set(warehouseId, next);
        return Promise.reject(new Error('Command timed out'));
      });

      runner.start(execution(run));
      await advance(INTERVAL);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);

      await advance(STORE_RETRY);
      expect(engineStep).toHaveBeenNthCalledWith(2, expect.objectContaining({ tick: 1 }));
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(2);
    });

    it('stops on corrupt persisted state without treating it as missing or transient', async () => {
      store.get.mockRejectedValueOnce(new SimulationStateCorruptError());
      runner.start(execution(run));
      await advance(INTERVAL * 4);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).not.toHaveBeenCalled();
      expect(store.tryAcquire).toHaveBeenCalledTimes(1);
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(recording.logs).toContainEqual(
        expect.objectContaining({ level: 'error', event: 'simulation.runner.state_corrupt' }),
      );
    });

    it('does not roll back a confirmed write when release throws', async () => {
      store.release.mockRejectedValueOnce(new SimulationStoreUnavailableError());
      runner.start(execution(run));
      await advance(INTERVAL);

      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);
      expect(recording.logs).toContainEqual(
        expect.objectContaining({ level: 'warn', event: 'simulation.runner.lock_release_failed' }),
      );

      // Simulate expiration/release of the old lock before the next attempt.
      store.locks.delete(WAREHOUSE);
      await advance(INTERVAL);
      expect(engineStep).toHaveBeenNthCalledWith(2, expect.objectContaining({ tick: 1 }));
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(2);
    });
  });

  describe('critical engine errors', () => {
    // Only the fields of the public CORE error consumed by Runner are needed
    // in this mock; engine-specific validation is covered by engine tests.
    const coreFailure: StepResult = {
      success: false,
      source: 'CORE',
      error: {
        code: 'ROBOT_COLLISION',
        message: 'Robot collision detected',
      } as Extract<StepResult, { source: 'CORE' }>['error'],
    };

    it('persists the last valid state and CORE error, then stops the timer', async () => {
      engineStep.mockReturnValueOnce(coreFailure);
      runner.start(execution(run));
      await advance(INTERVAL * 4);

      const saved = store.runs.get(WAREHOUSE);
      expect(saved).toEqual({
        id: run.id,
        warehouseId: WAREHOUSE,
        status: 'error',
        state: run.state,
        error: {
          code: 'ROBOT_COLLISION',
          message: 'Simulation step failed: ROBOT_COLLISION',
          tick: 1,
        },
      });
      expect(saved).not.toHaveProperty('executionId');
      expect(saved).not.toHaveProperty('ownerInstanceId');
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(recording.logs).toContainEqual(
        expect.objectContaining({
          level: 'error',
          event: 'simulation.runner.engine_error',
          context: expect.objectContaining({ code: 'ROBOT_COLLISION', tick: 1 }),
        }),
      );
    });

    it('persists an orchestration failure without advancing the tick', async () => {
      // The runner consumes the source discriminator, not the internal error array.
      engineStep.mockReturnValueOnce({ success: false, source: 'ORCHESTRATOR', errors: [] });
      runner.start(execution(run));
      await advance(INTERVAL * 3);

      expect(store.runs.get(WAREHOUSE)).toMatchObject({
        status: 'error',
        state: run.state,
        error: { code: 'ORCHESTRATOR_ERROR', tick: 1 },
      });
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('sanitizes an unexpected engine exception and preserves the previous state', async () => {
      const later = makeRun({ state: { ...run.state, tick: 41 } });
      store.runs.set(WAREHOUSE, later);
      engineStep.mockImplementationOnce(() => {
        throw new Error('private engine exception details');
      });

      runner.start(execution(later));
      await advance(INTERVAL * 3);

      expect(store.runs.get(WAREHOUSE)).toMatchObject({
        status: 'error',
        state: later.state,
        error: {
          code: 'ENGINE_EXCEPTION',
          message: 'Unexpected simulation engine error',
          tick: 42,
        },
      });
      expect(JSON.stringify(store.runs.get(WAREHOUSE))).not.toContain(
        'private engine exception details',
      );
      expect(engineStep).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not report an engine error as applied when CAS loses the lock', async () => {
      engineStep.mockReturnValueOnce(coreFailure);
      store.compareAndSet.mockResolvedValueOnce('lock-lost');
      runner.start(execution(run));
      await advance(INTERVAL);

      expect(store.runs.get(WAREHOUSE)).toEqual(run);
      expect(recording.logs.some((entry) => entry.event === 'simulation.runner.engine_error')).toBe(
        false,
      );

      await advance(LOCK_RETRY);
      expect(store.runs.get(WAREHOUSE)?.state.tick).toBe(1);
      expect(engineStep).toHaveBeenCalledTimes(2);
    });

    it('stops without stepping when Redis already contains an error run', async () => {
      store.runs.set(WAREHOUSE, {
        id: run.id,
        warehouseId: run.warehouseId,
        state: run.state,
        status: 'error',
        error: { code: 'ROBOT_COLLISION', message: 'Robot collision detected', tick: 1 },
      });
      runner.start(execution(run));
      await advance(INTERVAL * 3);

      expect(engineStep).not.toHaveBeenCalled();
      expect(store.compareAndSet).not.toHaveBeenCalled();
      expect(store.release).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
