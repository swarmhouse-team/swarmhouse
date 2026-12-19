import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { SimulationExecution } from '../../../application/ports';

import { RedisSimulationExecutionEventsSubscriber } from './redis-simulation-execution-events.subscriber';

const CHANNEL = 'simulation-runtime:test:execution-events';

const OWNER_INSTANCE_ID = 'api-instance-1';

const EXECUTION = {
  warehouseId: 'warehouse-1',
  id: 'run-1',
  executionId: 'execution-1',
  ownerInstanceId: OWNER_INSTANCE_ID,
} satisfies SimulationExecution;

const MESSAGE = JSON.stringify({
  type: 'SIMULATION_EXECUTION_STOPPED',
  ...EXECUTION,
});

class FakeRedisSubscriber extends EventEmitter {
  readonly connect = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

  readonly disconnect = vi.fn<() => void>();

  readonly subscribe = vi.fn<(channel: string) => Promise<number>>().mockResolvedValue(1);
}

function setup(redisConfigured = true) {
  const redis = new FakeRedisSubscriber();

  const runner = {
    start: vi.fn<(execution: SimulationExecution) => void>(),
    stop: vi.fn<(execution: SimulationExecution) => void>(),
    isRunning: vi.fn().mockReturnValue(false),
  };

  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  } satisfies LoggerPort;

  const subscriber = new RedisSimulationExecutionEventsSubscriber(
    redisConfigured ? redis : null,
    CHANNEL,
    runner,
    logger,
    OWNER_INSTANCE_ID,
  );

  return {
    redis,
    runner,
    logger,
    subscriber,
  };
}

describe('RedisSimulationExecutionEventsSubscriber', () => {
  it('does not connect during construction', () => {
    const ctx = setup();

    expect(ctx.redis.connect).not.toHaveBeenCalled();
    expect(ctx.redis.subscribe).not.toHaveBeenCalled();

    expect(ctx.redis.listenerCount('ready')).toBe(0);
    expect(ctx.redis.listenerCount('message')).toBe(0);
    expect(ctx.redis.listenerCount('error')).toBe(0);
  });

  it('does nothing when Redis is not configured', () => {
    const ctx = setup(false);

    expect(() => {
      ctx.subscriber.onModuleInit();
      ctx.subscriber.onModuleDestroy();
    }).not.toThrow();

    expect(ctx.redis.connect).not.toHaveBeenCalled();
    expect(ctx.runner.stop).not.toHaveBeenCalled();
  });

  it('starts the connection once without blocking module initialization', () => {
    const ctx = setup();

    ctx.redis.connect.mockImplementation(() => new Promise<void>(() => {}));

    expect(ctx.subscriber.onModuleInit()).toBeUndefined();

    ctx.subscriber.onModuleInit();

    expect(ctx.redis.connect).toHaveBeenCalledTimes(1);

    expect(ctx.redis.listenerCount('ready')).toBe(1);
    expect(ctx.redis.listenerCount('message')).toBe(1);
    expect(ctx.redis.listenerCount('error')).toBe(1);

    expect(ctx.redis.subscribe).not.toHaveBeenCalled();
  });

  it('subscribes to the configured channel on every ready event', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    ctx.redis.emit('ready');

    expect(ctx.redis.subscribe).toHaveBeenCalledTimes(1);
    expect(ctx.redis.subscribe).toHaveBeenCalledWith(CHANNEL);

    // Simulate a successful reconnection.
    ctx.redis.emit('close'); // Добавили эту строку
    ctx.redis.emit('ready');

    expect(ctx.redis.subscribe).toHaveBeenCalledTimes(2);
    expect(ctx.redis.subscribe).toHaveBeenLastCalledWith(CHANNEL);
  });

  it('stops the execution identified by a valid message', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    ctx.redis.emit('message', CHANNEL, MESSAGE);

    expect(ctx.runner.stop).toHaveBeenCalledTimes(1);
    expect(ctx.runner.stop).toHaveBeenCalledWith(EXECUTION);

    expect(ctx.runner.start).not.toHaveBeenCalled();
  });

  it('ignores events belonging to another API instance', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    ctx.redis.emit(
      'message',
      CHANNEL,
      JSON.stringify({
        type: 'SIMULATION_EXECUTION_STOPPED',
        ...EXECUTION,
        ownerInstanceId: 'api-instance-2',
      }),
    );

    expect(ctx.runner.stop).not.toHaveBeenCalled();
  });

  it('ignores messages from another channel', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    ctx.redis.emit('message', 'another-channel', MESSAGE);

    expect(ctx.runner.stop).not.toHaveBeenCalled();
  });

  it('ignores malformed messages and logs a warning', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    expect(() => {
      ctx.redis.emit('message', CHANNEL, '{invalid');
    }).not.toThrow();

    expect(ctx.runner.stop).not.toHaveBeenCalled();

    expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.subscriber.invalid_message');
  });

  it('handles runner stop failures without throwing', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    ctx.runner.stop.mockImplementationOnce(() => {
      throw new Error('Runner stop failed');
    });

    expect(() => {
      ctx.redis.emit('message', CHANNEL, MESSAGE);
    }).not.toThrow();

    expect(ctx.logger.error).toHaveBeenCalledWith('simulation.subscriber.runner_stop_failed', {
      warehouseId: EXECUTION.warehouseId,
      runId: EXECUTION.id,
      executionId: EXECUTION.executionId,
      ownerInstanceId: EXECUTION.ownerInstanceId,
    });
  });

  it('handles an initial connection failure', async () => {
    const ctx = setup();

    ctx.redis.connect.mockRejectedValueOnce(new Error('Redis unavailable'));

    expect(() => {
      ctx.subscriber.onModuleInit();
    }).not.toThrow();

    await Promise.resolve();

    expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.subscriber.connect_failed');
  });

  it('handles a subscription failure and subscribes again after reconnecting', async () => {
    const ctx = setup();

    ctx.redis.subscribe.mockRejectedValueOnce(new Error('Subscription failed'));

    ctx.subscriber.onModuleInit();

    ctx.redis.emit('ready');

    await Promise.resolve();

    expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.subscriber.subscribe_failed');

    ctx.redis.emit('close');
    ctx.redis.emit('ready');

    expect(ctx.redis.subscribe).toHaveBeenCalledTimes(2);
  });

  it('handles Redis connection error events', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    expect(() => {
      ctx.redis.emit('error', new Error('Connection lost'));
    }).not.toThrow();

    expect(ctx.logger.warn).toHaveBeenCalledWith('simulation.subscriber.connection_error');
  });

  it('disconnects once and removes handlers when destroyed', () => {
    const ctx = setup();

    ctx.subscriber.onModuleInit();

    ctx.subscriber.onModuleDestroy();
    ctx.subscriber.onModuleDestroy();

    expect(ctx.redis.disconnect).toHaveBeenCalledTimes(1);

    expect(ctx.redis.listenerCount('ready')).toBe(0);
    expect(ctx.redis.listenerCount('close')).toBe(0);
    expect(ctx.redis.listenerCount('message')).toBe(0);
    expect(ctx.redis.listenerCount('error')).toBe(0);

    ctx.redis.emit('close');
    ctx.redis.emit('ready');
    ctx.redis.emit('message', CHANNEL, MESSAGE);

    expect(ctx.redis.subscribe).not.toHaveBeenCalled();
    expect(ctx.runner.stop).not.toHaveBeenCalled();

    ctx.subscriber.onModuleInit();

    expect(ctx.redis.connect).toHaveBeenCalledTimes(1);
  });
});
describe('RedisSimulationExecutionEventsSubscriber retry', () => {
  const CHANNEL = 'simulation-runtime:test:execution-events';

  function createRetryFixture() {
    const redis = Object.assign(new EventEmitter(), {
      connect: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),

      disconnect: vi.fn(),

      subscribe: vi.fn<(channel: string) => Promise<unknown>>().mockResolvedValue(1),
    });

    const runner = {
      start: vi.fn(),
      stop: vi.fn(),
      isRunning: vi.fn().mockReturnValue(false),
    };

    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };

    const subscriber = new RedisSimulationExecutionEventsSubscriber(
      redis,
      CHANNEL,
      runner,
      logger,
      'instance-a',
    );

    return {
      redis,
      runner,
      logger,
      subscriber,
    };
  }

  let fixture: ReturnType<typeof createRetryFixture>;

  beforeEach(() => {
    vi.useFakeTimers();

    fixture = createRetryFixture();

    fixture.subscriber.onModuleInit();
  });

  afterEach(() => {
    fixture.subscriber.onModuleDestroy();

    vi.useRealTimers();
  });

  it('retries a failed subscription after one second', async () => {
    const { redis } = fixture;

    redis.subscribe.mockRejectedValueOnce(new Error('Subscription failed'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(redis.subscribe).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);

    expect(redis.subscribe).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    expect(redis.subscribe).toHaveBeenCalledTimes(2);
    expect(redis.subscribe).toHaveBeenLastCalledWith(CHANNEL);
  });

  it('uses exponential backoff capped at thirty seconds', async () => {
    const { redis } = fixture;

    redis.subscribe.mockRejectedValue(new Error('Subscription failed'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    let expectedCalls = 1;

    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      await vi.advanceTimersByTimeAsync(delay - 1);

      expect(redis.subscribe).toHaveBeenCalledTimes(expectedCalls);

      await vi.advanceTimersByTimeAsync(1);

      expectedCalls += 1;

      expect(redis.subscribe).toHaveBeenCalledTimes(expectedCalls);
    }
  });

  it('stops retrying after a successful subscription', async () => {
    const { redis } = fixture;

    redis.subscribe
      .mockRejectedValueOnce(new Error('Subscription failed'))
      .mockRejectedValueOnce(new Error('Subscription failed'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(3_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(120_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(3);
  });

  it('resets the retry delay after reconnecting', async () => {
    const { redis } = fixture;

    redis.subscribe
      .mockRejectedValueOnce(new Error('Subscription failed'))
      .mockRejectedValueOnce(new Error('Subscription failed'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(3_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(3);

    redis.emit('close');

    redis.subscribe.mockRejectedValueOnce(new Error('Subscription failed after reconnect'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(redis.subscribe).toHaveBeenCalledTimes(4);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(5);
  });

  it('cancels pending retries when the connection closes', async () => {
    const { redis } = fixture;

    redis.subscribe.mockRejectedValueOnce(new Error('Subscription failed'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(1);

    redis.emit('close');

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(1);

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(redis.subscribe).toHaveBeenCalledTimes(2);
  });

  it('does not start parallel subscription attempts', async () => {
    const { redis } = fixture;

    redis.subscribe.mockImplementationOnce(() => new Promise<unknown>(() => {}));

    redis.emit('ready');
    redis.emit('ready');
    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(redis.subscribe).toHaveBeenCalledTimes(1);
  });

  it('cancels pending retries when the subscriber is destroyed', async () => {
    const { redis, subscriber } = fixture;

    redis.subscribe.mockRejectedValueOnce(new Error('Subscription failed'));

    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(vi.getTimerCount()).toBe(1);

    subscriber.onModuleDestroy();

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(1);
    expect(redis.disconnect).toHaveBeenCalledTimes(1);
  });
  it('ignores a failed subscription from a previous connection', async () => {
    const { redis } = fixture;

    let rejectOldSubscription!: (reason: Error) => void;

    redis.subscribe.mockImplementationOnce(
      () =>
        new Promise<unknown>((_resolve, reject) => {
          rejectOldSubscription = reject;
        }),
    );

    redis.emit('ready');

    expect(redis.subscribe).toHaveBeenCalledTimes(1);

    redis.emit('close');
    redis.emit('ready');

    await vi.advanceTimersByTimeAsync(0);

    expect(redis.subscribe).toHaveBeenCalledTimes(2);

    rejectOldSubscription(new Error('Old subscription failed'));

    await vi.advanceTimersByTimeAsync(60_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not schedule a retry when a subscription fails after destruction', async () => {
    const { redis, subscriber } = fixture;

    let rejectSubscription!: (reason: Error) => void;

    redis.subscribe.mockImplementationOnce(
      () =>
        new Promise<unknown>((_resolve, reject) => {
          rejectSubscription = reject;
        }),
    );

    redis.emit('ready');

    subscriber.onModuleDestroy();

    rejectSubscription(new Error('Subscription failed'));

    await vi.advanceTimersByTimeAsync(60_000);

    expect(redis.subscribe).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
