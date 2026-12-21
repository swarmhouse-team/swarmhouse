import type { RedisOptions } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PubSubError } from './pubsub.error';
import { RedisPubSub } from './redis-pubsub';

interface MockRedis {
  url: string;
  options: RedisOptions;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  publish: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
  emit: (event: string, ...args: string[]) => void;
}
const state = vi.hoisted(() => ({ clients: [] as MockRedis[] }));
vi.mock('ioredis', () => ({
  default: class {
    listeners = new Map<string, ((...args: string[]) => void)[]>();
    connect = vi.fn(async () => undefined);
    disconnect = vi.fn();
    publish = vi.fn(async () => 1);
    subscribe = vi.fn(async () => 1);
    unsubscribe = vi.fn(async () => 0);
    constructor(
      readonly url: string,
      readonly options: RedisOptions,
    ) {
      state.clients.push(this as unknown as MockRedis);
    }
    on(event: string, fn: (...args: string[]) => void) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
      return this;
    }
    off(event: string, fn: (...args: string[]) => void) {
      this.listeners.set(
        event,
        (this.listeners.get(event) ?? []).filter((item) => item !== fn),
      );
      return this;
    }
    emit(event: string, ...args: string[]) {
      for (const fn of this.listeners.get(event) ?? []) fn(...args);
    }
  },
}));

describe('RedisPubSub', () => {
  afterEach(() => {
    state.clients.length = 0;
  });
  it('publishes JSON and delivers parsed payload to multiple handlers', async () => {
    const bus = new RedisPubSub('redis://localhost');
    const [pub, sub] = state.clients;
    const received: unknown[] = [];
    bus.subscribe('jobs', (data) => {
      received.push(data);
    });
    bus.subscribe('jobs', async (data) => {
      received.push(data);
    });
    await bus.start();
    await bus.publish('jobs', { id: 2 });
    expect(pub?.publish).toHaveBeenCalledWith('swarmhouse:events:jobs', '{"data":{"id":2}}');
    sub?.emit('message', 'swarmhouse:events:jobs', '{"data":{"id":2}}');
    await vi.waitFor(() => expect(received).toEqual([{ id: 2 }, { id: 2 }]));
    await bus.stop();
  });
  it('isolates handler failures and removes subscription after last unsubscribe', async () => {
    const bus = new RedisPubSub('redis://localhost');
    const [, sub] = state.clients;
    const next = vi.fn();
    const off = bus.subscribe('x', () => {
      throw Error('secret');
    });
    const offNext = bus.subscribe('x', next);
    await bus.start();
    sub?.emit('message', 'swarmhouse:events:x', '{"data":1}');
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(1));
    off();
    expect(sub?.unsubscribe).not.toHaveBeenCalled();
    offNext();
    offNext();
    await vi.waitFor(() => expect(sub?.unsubscribe).toHaveBeenCalledWith('swarmhouse:events:x'));
    await bus.stop();
  });
  it('rejects publishing before ready without queueing and skips malformed messages', async () => {
    const bus = new RedisPubSub('redis://localhost');
    const [pub, sub] = state.clients;
    await expect(bus.publish('x', 1)).rejects.toMatchObject({ kind: 'unavailable' });
    const handler = vi.fn();
    bus.subscribe('x', handler);
    await bus.start();
    sub?.emit('message', 'swarmhouse:events:x', '{broken');
    await Promise.resolve();
    expect(handler).not.toHaveBeenCalled();
    await bus.stop();
    expect(pub?.publish).not.toHaveBeenCalled();
  });
  it('rejects empty channels and non-JSON top-level values', async () => {
    const bus = new RedisPubSub('redis://localhost');
    expect(() => bus.subscribe('  ', vi.fn())).toThrow(PubSubError);
    await bus.start();
    await expect(bus.publish('x', undefined)).rejects.toMatchObject({ kind: 'invalid_data' });
    await bus.stop();
  });
  it('restores only subscriptions that still have handlers after reconnect', async () => {
    const bus = new RedisPubSub('redis://localhost');
    const [, sub] = state.clients;
    const remove = bus.subscribe('old', vi.fn());
    bus.subscribe('current', vi.fn());
    await bus.start();
    remove();
    sub?.emit('ready');
    await vi.waitFor(() =>
      expect(sub?.subscribe).toHaveBeenLastCalledWith('swarmhouse:events:current'),
    );
    await bus.stop();
  });
  it('rejects nested values that cannot be represented as JSON', async () => {
    const bus = new RedisPubSub('redis://localhost');
    await bus.start();
    const circular: { self?: unknown } = {};
    circular.self = circular;
    await expect(bus.publish('x', { nested: undefined })).rejects.toMatchObject({
      kind: 'invalid_data',
    });
    await expect(bus.publish('x', 1n)).rejects.toMatchObject({ kind: 'invalid_data' });
    await expect(bus.publish('x', circular)).rejects.toMatchObject({ kind: 'invalid_data' });
    await bus.stop();
  });
});
