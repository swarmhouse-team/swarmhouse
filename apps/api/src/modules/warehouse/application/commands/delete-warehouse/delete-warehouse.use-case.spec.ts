import { ownerAccess } from '../../testing/owner-fixture';
import { describe, expect, it } from 'vitest';

import { CacheError } from '../../../../../cache/application/errors/cache.error';

import {
  WarehouseForbiddenError,
  WarehouseNotFoundError,
  WarehouseSimulationActiveError,
} from '../../errors/application.errors';

import {
  SimulationBusyError,
  SimulationStateCorruptError,
  SimulationStoreUnavailableError,
} from '../../../../simulation-runtime/application/errors';

import type { SimulationRun } from '../../../../simulation-runtime/domain/simulation-run';
import type { SimulationLockService } from '../../../../simulation-runtime/application/services';

import type { WarehouseLifecycleLock } from '../../ports/system/warehouse-lifecycle-lock';

import type {
  DeleteWarehouseResult,
  StoredWarehouse,
} from '../../ports/repositories/warehouse.repository';

import {
  createRecordingLogger,
  type LogEntry,
} from '../../../../../common/testing/create-recording-logger';

import {
  createRecordingNotifier,
  type WarehouseNotice,
} from '../../testing/create-recording-notifier';

import { RecordingCache } from '../../../../../common/testing/recording-cache';
import { stubWarehouses, stubMaps } from '../../testing/stub-warehouse-repositories';
import { FakeTransaction } from '../../../../../common/testing/fake-transaction';
import { warehouseDetailsCacheKey } from '../../queries/warehouse-cache.policy';

import { DeleteWarehouse } from './delete-warehouse.use-case';

const input = {
  actorUserId: 'owner',
  warehouseId: 'wh-1',
};

interface Harness {
  useCase: DeleteWarehouse;
  calls: string[];
  steps: string[];
  accessChecksInTransaction: boolean[];
  stateReadsInTransaction: boolean[];
  logs: LogEntry[];
  notices: WarehouseNotice[];
  cache: RecordingCache;
  failNotifier: (error: Error) => void;
}

function createHarness(options?: {
  found?: StoredWarehouse | null;
  deleteResult?: DeleteWarehouseResult;
  deleteMapsError?: Error;
  deleteWarehouseError?: Error;
  afterCallback?: () => Promise<void>;
  simulationStatus?: SimulationRun['status'];
  storeError?: Error;
  simulationLockError?: Error;
  warehouseLockError?: Error;
  accessFailure?: {
    at: number;
    error: Error;
  };
}): Harness {
  const calls: string[] = [];
  const steps: string[] = [];
  const accessChecksInTransaction: boolean[] = [];
  const stateReadsInTransaction: boolean[] = [];

  const cache = new RecordingCache();
  const { logger, logs } = createRecordingLogger();
  const { notifier, notices, failWith } = createRecordingNotifier();

  const transaction = new FakeTransaction(logger, options?.afterCallback);

  let accessChecks = 0;

  const access = {
    async requireOwner(warehouseId: string, userId: string) {
      accessChecks += 1;

      steps.push(`requireOwner:${warehouseId}`);
      accessChecksInTransaction.push(transaction.isActive);

      if (options?.accessFailure && options.accessFailure.at === accessChecks) {
        throw options.accessFailure.error;
      }

      await ownerAccess.requireOwner(warehouseId, userId);
    },
  };

  const simulationLock: Pick<SimulationLockService, 'withLock'> = {
    async withLock<T>(warehouseId: string, operation: (token: string) => Promise<T>): Promise<T> {
      steps.push(`redis-lock:${warehouseId}`);

      if (options?.simulationLockError) {
        throw options.simulationLockError;
      }

      try {
        return await operation('lock-token');
      } finally {
        steps.push(`redis-release:${warehouseId}`);
      }
    },
  };

  const warehouseLock: WarehouseLifecycleLock = {
    async withLock<T>(warehouseId: string, operation: () => Promise<T>): Promise<T> {
      steps.push(`db-lock:${warehouseId}`);

      if (options?.warehouseLockError) {
        throw options.warehouseLockError;
      }

      try {
        return await transaction.run(operation);
      } finally {
        steps.push(`db-lock-finished:${warehouseId}`);
      }
    },
  };

  const simulationStore = {
    async get(warehouseId: string): Promise<Pick<SimulationRun, 'status'> | null> {
      steps.push(`simulation-read:${warehouseId}`);
      stateReadsInTransaction.push(transaction.isActive);

      if (options?.storeError) {
        throw options.storeError;
      }

      return options?.simulationStatus === undefined ? null : { status: options.simulationStatus };
    },
  };

  const warehouses = stubWarehouses({
    async findById(warehouseId) {
      calls.push(`findById:${warehouseId}`);
      steps.push(`findById:${warehouseId}`);

      return options?.found === undefined
        ? {
            id: 'wh-1',
            name: 'Main',
            createdAt: null,
            updatedAt: null,
          }
        : options.found;
    },

    async delete(warehouseId) {
      calls.push(`delete-warehouse:${warehouseId}`);
      steps.push(`delete-warehouse:${warehouseId}`);

      if (options?.deleteWarehouseError) {
        throw options.deleteWarehouseError;
      }

      return options?.deleteResult ?? { status: 'deleted' };
    },
  });

  const maps = stubMaps({
    async deleteByWarehouseId(warehouseId) {
      calls.push(`delete-maps:${warehouseId}`);
      steps.push(`delete-maps:${warehouseId}`);

      if (options?.deleteMapsError) {
        throw options.deleteMapsError;
      }
    },
  });

  return {
    useCase: new DeleteWarehouse(
      access,
      transaction,
      warehouses,
      maps,
      cache,
      logger,
      notifier,
      simulationLock,
      warehouseLock,
      simulationStore,
    ),
    calls,
    steps,
    accessChecksInTransaction,
    stateReadsInTransaction,
    logs,
    notices,
    cache,
    failNotifier: failWith,
  };
}

describe('DeleteWarehouse', () => {
  it('deletes maps before the warehouse', async () => {
    const harness = createHarness();

    await harness.useCase.execute(input);

    expect(harness.calls).toEqual(['findById:wh-1', 'delete-maps:wh-1', 'delete-warehouse:wh-1']);

    expect(harness.cache.deleted).toEqual([warehouseDetailsCacheKey('wh-1')]);

    expect(harness.logs).toEqual([
      {
        level: 'info',
        event: 'warehouse.deleted',
        context: { warehouseId: 'wh-1' },
      },
    ]);
  });

  it('still deletes the second key when the first cache delete fails', async () => {
    const harness = createHarness();

    harness.cache.deleteErrors.push(new CacheError('unavailable'));

    await harness.useCase.execute(input);

    expect(harness.cache.deleted).toEqual([warehouseDetailsCacheKey('wh-1')]);

    expect(harness.logs[0]).toMatchObject({
      event: 'warehouse.cache.invalidate_failed',
      context: { kind: 'unavailable' },
    });
  });

  it('does not delete when the warehouse is missing', async () => {
    const harness = createHarness({ found: null });

    await expect(harness.useCase.execute(input)).rejects.toMatchObject({
      name: 'WarehouseNotFoundError',
      details: { warehouseId: 'wh-1' },
    });

    expect(harness.calls).toEqual(['findById:wh-1']);
    expect(harness.logs).toEqual([]);
  });

  it('deletes a warehouse that has no maps', async () => {
    const harness = createHarness();

    await expect(harness.useCase.execute(input)).resolves.toBeUndefined();

    expect(harness.calls).toContain('delete-maps:wh-1');
    expect(harness.calls).toContain('delete-warehouse:wh-1');
  });

  it('does not delete the warehouse when map deletion fails', async () => {
    const failure = new Error('maps unavailable');

    const harness = createHarness({
      deleteMapsError: failure,
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.calls).not.toContain('delete-warehouse:wh-1');
  });

  it('propagates a warehouse delete error unchanged', async () => {
    const failure = new Error('warehouse unavailable');

    const harness = createHarness({
      deleteWarehouseError: failure,
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);
  });

  it('rejects when the warehouse disappears before delete', async () => {
    const harness = createHarness({
      deleteResult: { status: 'not_found' },
    });

    await expect(harness.useCase.execute(input)).rejects.toBeInstanceOf(WarehouseNotFoundError);

    expect(harness.calls).toContain('delete-maps:wh-1');
    expect(harness.calls).toContain('delete-warehouse:wh-1');
  });

  it('rejects with the commit error after a successful callback', async () => {
    const failure = new Error('commit failed');

    const harness = createHarness({
      afterCallback: () => {
        throw failure;
      },
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.cache.deleted).toEqual([]);
    expect(harness.logs).toEqual([]);
  });

  it('logs warehouse.deleted only after the transaction commits', async () => {
    let release: (() => void) | undefined;

    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const harness = createHarness({
      afterCallback: () => gate,
    });

    let settled = false;

    const pending = harness.useCase.execute(input).finally(() => {
      settled = true;
    });

    await Promise.resolve();

    expect(settled).toBe(false);
    expect(harness.logs).toEqual([]);

    release?.();

    await pending;

    expect(settled).toBe(true);

    expect(harness.logs).toEqual([
      {
        level: 'info',
        event: 'warehouse.deleted',
        context: { warehouseId: 'wh-1' },
      },
    ]);

    expect(harness.notices).toEqual([
      {
        type: 'warehouseDeleted',
        notice: { warehouseId: 'wh-1' },
      },
    ]);
  });

  it('does not publish when the warehouse is missing', async () => {
    const harness = createHarness({ found: null });

    await expect(harness.useCase.execute(input)).rejects.toMatchObject({
      name: 'WarehouseNotFoundError',
    });

    expect(harness.notices).toEqual([]);
  });

  it('publishes when the details delete throws', async () => {
    const harness = createHarness();

    harness.cache.unexpectedDeleteError = new Error('redis://secret');

    await expect(harness.useCase.execute(input)).resolves.toBeUndefined();

    expect(harness.cache.deleted).toEqual([warehouseDetailsCacheKey('wh-1')]);

    expect(harness.notices).toEqual([
      {
        type: 'warehouseDeleted',
        notice: { warehouseId: 'wh-1' },
      },
    ]);

    expect(harness.logs.filter((entry) => entry.level === 'error')).toHaveLength(1);

    expect(JSON.stringify(harness.logs)).not.toContain('redis://secret');
  });

  it('returns after the notifier throws', async () => {
    const harness = createHarness();

    harness.failNotifier(new Error('socket down'));

    await expect(harness.useCase.execute(input)).resolves.toBeUndefined();

    expect(harness.notices).toEqual([
      {
        type: 'warehouseDeleted',
        notice: { warehouseId: 'wh-1' },
      },
    ]);

    expect(harness.logs).toContainEqual({
      level: 'error',
      event: 'warehouse.realtime.publish_failed',
      context: { errorClass: 'Error' },
    });

    expect(JSON.stringify(harness.logs)).not.toContain('socket down');
  });

  it('returns when cache and notifier both throw', async () => {
    const harness = createHarness();

    harness.cache.unexpectedDeleteError = new Error('redis://secret');
    harness.failNotifier(new Error('socket down'));

    await expect(harness.useCase.execute(input)).resolves.toBeUndefined();

    expect(harness.cache.deleted).toEqual([warehouseDetailsCacheKey('wh-1')]);

    expect(harness.notices).toEqual([
      {
        type: 'warehouseDeleted',
        notice: { warehouseId: 'wh-1' },
      },
    ]);

    expect(JSON.stringify(harness.logs)).not.toContain('redis://secret');
    expect(JSON.stringify(harness.logs)).not.toContain('socket down');
  });

  // Warehouse lifecycle and simulation protection.

  it('acquires locks and checks simulation state before deleting', async () => {
    const harness = createHarness();

    await harness.useCase.execute(input);

    expect(harness.steps).toEqual([
      'requireOwner:wh-1',
      'redis-lock:wh-1',
      'db-lock:wh-1',
      'requireOwner:wh-1',
      'findById:wh-1',
      'simulation-read:wh-1',
      'delete-maps:wh-1',
      'delete-warehouse:wh-1',
      'db-lock-finished:wh-1',
      'redis-release:wh-1',
    ]);

    expect(harness.accessChecksInTransaction).toEqual([false, true]);

    expect(harness.stateReadsInTransaction).toEqual([true]);
  });

  it('rejects unauthorized users before acquiring either lock', async () => {
    const failure = new WarehouseForbiddenError();

    const harness = createHarness({
      accessFailure: {
        at: 1,
        error: failure,
      },
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.steps).toEqual(['requireOwner:wh-1']);
    expect(harness.accessChecksInTransaction).toEqual([false]);
    expect(harness.calls).toEqual([]);
    expect(harness.cache.deleted).toEqual([]);
    expect(harness.notices).toEqual([]);
  });

  it('rechecks ownership after acquiring both locks', async () => {
    const failure = new WarehouseForbiddenError();

    const harness = createHarness({
      accessFailure: {
        at: 2,
        error: failure,
      },
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.steps).toEqual([
      'requireOwner:wh-1',
      'redis-lock:wh-1',
      'db-lock:wh-1',
      'requireOwner:wh-1',
      'db-lock-finished:wh-1',
      'redis-release:wh-1',
    ]);

    expect(harness.calls).toEqual([]);
    expect(harness.stateReadsInTransaction).toEqual([]);
    expect(harness.cache.deleted).toEqual([]);
    expect(harness.notices).toEqual([]);
  });

  it('does not delete when the warehouse disappears before the PostgreSQL lock', async () => {
    const failure = new WarehouseNotFoundError({
      warehouseId: 'wh-1',
    });

    const harness = createHarness({
      warehouseLockError: failure,
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.steps).toEqual([
      'requireOwner:wh-1',
      'redis-lock:wh-1',
      'db-lock:wh-1',
      'redis-release:wh-1',
    ]);

    expect(harness.calls).toEqual([]);
    expect(harness.stateReadsInTransaction).toEqual([]);
    expect(harness.cache.deleted).toEqual([]);
    expect(harness.notices).toEqual([]);
  });

  it.each(['running', 'paused', 'error', 'interrupted'] as const)(
    'rejects deletion when simulation is %s',
    async (simulationStatus) => {
      const harness = createHarness({
        simulationStatus,
      });

      await expect(harness.useCase.execute(input)).rejects.toBeInstanceOf(
        WarehouseSimulationActiveError,
      );

      expect(harness.calls).toEqual(['findById:wh-1']);

      expect(harness.stateReadsInTransaction).toEqual([true]);

      expect(harness.steps.slice(-2)).toEqual(['db-lock-finished:wh-1', 'redis-release:wh-1']);

      expect(harness.cache.deleted).toEqual([]);
      expect(harness.notices).toEqual([]);

      expect(harness.logs).not.toContainEqual(
        expect.objectContaining({
          event: 'warehouse.deleted',
        }),
      );
    },
  );

  it('does not delete when simulation state is corrupt', async () => {
    const failure = new SimulationStateCorruptError();

    const harness = createHarness({
      storeError: failure,
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.calls).toEqual(['findById:wh-1']);
    expect(harness.cache.deleted).toEqual([]);
    expect(harness.notices).toEqual([]);

    expect(harness.logs).toContainEqual({
      level: 'error',
      event: 'simulation.delete.state_corrupt',
      context: {
        warehouseId: 'wh-1',
        operation: 'read',
      },
    });

    expect(harness.steps.slice(-2)).toEqual(['db-lock-finished:wh-1', 'redis-release:wh-1']);
  });

  it('does not delete when simulation state cannot be read', async () => {
    const harness = createHarness({
      storeError: new Error('redis unavailable'),
    });

    await expect(harness.useCase.execute(input)).rejects.toBeInstanceOf(
      SimulationStoreUnavailableError,
    );

    expect(harness.calls).toEqual(['findById:wh-1']);
    expect(harness.cache.deleted).toEqual([]);
    expect(harness.notices).toEqual([]);

    expect(harness.logs).toContainEqual({
      level: 'warn',
      event: 'simulation.delete.store_failure',
      context: {
        warehouseId: 'wh-1',
        operation: 'read',
      },
    });

    expect(harness.steps.slice(-2)).toEqual(['db-lock-finished:wh-1', 'redis-release:wh-1']);
  });

  it('does not delete when the simulation lock cannot be acquired', async () => {
    const failure = new SimulationBusyError('wh-1');

    const harness = createHarness({
      simulationLockError: failure,
    });

    await expect(harness.useCase.execute(input)).rejects.toBe(failure);

    expect(harness.steps).toEqual(['requireOwner:wh-1', 'redis-lock:wh-1']);

    expect(harness.calls).toEqual([]);
    expect(harness.stateReadsInTransaction).toEqual([]);
    expect(harness.cache.deleted).toEqual([]);
    expect(harness.notices).toEqual([]);
  });

  it('keeps the Redis lock until the warehouse transaction commits', async () => {
    let releaseCommit!: () => void;
    let markCommitStarted!: () => void;

    const commitGate = new Promise<void>((resolve) => {
      releaseCommit = resolve;
    });

    const commitStarted = new Promise<void>((resolve) => {
      markCommitStarted = resolve;
    });

    const harness = createHarness({
      afterCallback: async () => {
        markCommitStarted();
        await commitGate;
      },
    });

    const pending = harness.useCase.execute(input);

    await commitStarted;

    try {
      expect(harness.steps).toContain('redis-lock:wh-1');
      expect(harness.steps).toContain('db-lock:wh-1');
      expect(harness.steps).not.toContain('redis-release:wh-1');

      expect(harness.cache.deleted).toEqual([]);
      expect(harness.notices).toEqual([]);
    } finally {
      releaseCommit();
      await pending;
    }

    expect(harness.steps.slice(-2)).toEqual(['db-lock-finished:wh-1', 'redis-release:wh-1']);
  });
});
