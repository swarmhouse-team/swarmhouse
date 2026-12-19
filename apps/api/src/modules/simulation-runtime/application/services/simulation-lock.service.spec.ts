import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IdGenerator } from '../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../common/application/logger.port';

import { SimulationBusyError } from '../errors/simulation-busy.error';
import { SimulationStoreUnavailableError } from '../errors/simulation-store-unavailable.error';

import type { SimulationStateStore } from '../ports/simulation-state.store';

import { SimulationLockService } from './simulation-lock.service';

const WAREHOUSE_ID = 'warehouse-1';

function setup() {
  let nextId = 0;

  const ids = {
    next: vi.fn(() => `token-${++nextId}`),
  } satisfies IdGenerator;

  const logger = {
    debug: vi.fn<LoggerPort['debug']>(),
    info: vi.fn<LoggerPort['info']>(),
    warn: vi.fn<LoggerPort['warn']>(),
    error: vi.fn<LoggerPort['error']>(),
  } satisfies LoggerPort;

  const store = {
    get: vi.fn<SimulationStateStore['get']>(),
    tryAcquire: vi.fn<SimulationStateStore['tryAcquire']>().mockResolvedValue(true),
    release: vi.fn<SimulationStateStore['release']>().mockResolvedValue(true),
    hasActiveHeartbeat: vi.fn<SimulationStateStore['hasActiveHeartbeat']>().mockResolvedValue(true),
    resetCorruptState: vi
      .fn<SimulationStateStore['resetCorruptState']>()
      .mockResolvedValue('conflict'),
    compareAndSet: vi.fn<SimulationStateStore['compareAndSet']>(),
  } satisfies SimulationStateStore;

  const service = new SimulationLockService(store, ids, logger);

  return { service, store, ids, logger };
}

describe('SimulationLockService', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('acquires a lock and returns the operation result', async () => {
    const { service, store } = setup();

    const operation = vi.fn(async () => 'result');

    await expect(service.withLock(WAREHOUSE_ID, operation)).resolves.toBe('result');

    expect(store.tryAcquire).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'token-1');

    expect(operation).toHaveBeenCalledExactlyOnceWith('token-1');

    expect(store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'token-1');
  });

  it('waits for the operation to finish before releasing the lock', async () => {
    const { service, store } = setup();

    const operation = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => resolve('result'), 500);
        }),
    );

    const result = service.withLock(WAREHOUSE_ID, operation);

    await vi.advanceTimersByTimeAsync(499);

    expect(operation).toHaveBeenCalledTimes(1);
    expect(store.release).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    await expect(result).resolves.toBe('result');

    expect(store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'token-1');
  });

  it('retries a busy lock every 100 ms using fresh tokens', async () => {
    const { service, store, ids } = setup();

    store.tryAcquire
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const operation = vi.fn(async () => 'result');

    const result = service.withLock(WAREHOUSE_ID, operation);

    await vi.advanceTimersByTimeAsync(99);

    expect(store.tryAcquire).toHaveBeenCalledTimes(1);
    expect(operation).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(store.tryAcquire).toHaveBeenCalledTimes(2);
    expect(operation).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toBe('result');

    expect(store.tryAcquire.mock.calls).toEqual([
      [WAREHOUSE_ID, 'token-1'],
      [WAREHOUSE_ID, 'token-2'],
      [WAREHOUSE_ID, 'token-3'],
    ]);

    expect(ids.next).toHaveBeenCalledTimes(3);

    expect(operation).toHaveBeenCalledExactlyOnceWith('token-3');

    expect(store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'token-3');
  });

  it('throws SimulationBusyError after 10 seconds', async () => {
    const { service, store } = setup();

    store.tryAcquire.mockResolvedValue(false);

    const operation = vi.fn(async () => 'result');

    const result = service.withLock(WAREHOUSE_ID, operation);

    const rejection = expect(result).rejects.toBeInstanceOf(SimulationBusyError);

    await vi.advanceTimersByTimeAsync(9_999);

    expect(store.tryAcquire).toHaveBeenCalledTimes(100);
    expect(operation).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    await rejection;

    expect(store.tryAcquire).toHaveBeenCalledTimes(100);
    expect(operation).not.toHaveBeenCalled();
    expect(store.release).not.toHaveBeenCalled();

    const tokens = store.tryAcquire.mock.calls.map(([, token]) => token);

    expect(new Set(tokens).size).toBe(100);
  });

  it('releases a lock acquired after the waiting deadline', async () => {
    const { service, store } = setup();

    store.tryAcquire.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          setTimeout(() => resolve(true), 10_001);
        }),
    );

    const operation = vi.fn(async () => 'result');

    const result = service.withLock(WAREHOUSE_ID, operation);

    const rejection = expect(result).rejects.toBeInstanceOf(SimulationBusyError);

    await vi.advanceTimersByTimeAsync(10_001);

    await rejection;

    expect(operation).not.toHaveBeenCalled();

    expect(store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'token-1');
  });

  it('wraps an acquisition error without retrying', async () => {
    const { service, store, logger } = setup();

    const error = new Error('Redis unavailable');

    store.tryAcquire.mockRejectedValue(error);

    const operation = vi.fn(async () => 'result');

    await expect(service.withLock(WAREHOUSE_ID, operation)).rejects.toMatchObject({
      name: 'SimulationStoreUnavailableError',
      originalError: error,
    });

    expect(store.tryAcquire).toHaveBeenCalledTimes(1);
    expect(operation).not.toHaveBeenCalled();
    expect(store.release).not.toHaveBeenCalled();

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('simulation.lock.acquire_failed', {
      warehouseId: WAREHOUSE_ID,
    });
  });
  it('preserves an existing store unavailable error', async () => {
    const { service, store } = setup();

    const error = new SimulationStoreUnavailableError();

    store.tryAcquire.mockRejectedValue(error);

    const operation = vi.fn(async () => 'result');

    await expect(service.withLock(WAREHOUSE_ID, operation)).rejects.toBe(error);

    expect(store.tryAcquire).toHaveBeenCalledTimes(1);
    expect(operation).not.toHaveBeenCalled();
    expect(store.release).not.toHaveBeenCalled();
  });

  it('releases the lock when the operation fails', async () => {
    const { service, store } = setup();

    const error = new Error('Operation failed');

    const operation = vi.fn(async () => {
      throw error;
    });

    await expect(service.withLock(WAREHOUSE_ID, operation)).rejects.toBe(error);

    expect(store.release).toHaveBeenCalledExactlyOnceWith(WAREHOUSE_ID, 'token-1');
  });

  it('preserves a successful result when release returns false', async () => {
    const { service, store, logger } = setup();

    store.release.mockResolvedValue(false);

    await expect(service.withLock(WAREHOUSE_ID, async () => 'result')).resolves.toBe('result');

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('simulation.lock.not_released', {
      warehouseId: WAREHOUSE_ID,
    });
  });

  it('preserves a successful result when release throws', async () => {
    const { service, store, logger } = setup();

    store.release.mockRejectedValue(new Error('Redis unavailable'));

    await expect(service.withLock(WAREHOUSE_ID, async () => 'result')).resolves.toBe('result');

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('simulation.lock.release_failed', {
      warehouseId: WAREHOUSE_ID,
    });
  });

  it('preserves the original operation error when release also fails', async () => {
    const { service, store, logger } = setup();

    const operationError = new Error('Operation failed');

    store.release.mockRejectedValue(new Error('Release failed'));

    await expect(
      service.withLock(WAREHOUSE_ID, async () => {
        throw operationError;
      }),
    ).rejects.toBe(operationError);

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('simulation.lock.release_failed', {
      warehouseId: WAREHOUSE_ID,
    });
  });
});
