import { describe, expect, it } from 'vitest';

import { simulationRedisClientOptions } from './redis-client.options';

import { simulationRedisSubscriberClientOptions } from './redis-subscriber-client.options';

describe('simulationRedisSubscriberClientOptions', () => {
  it('does not connect automatically during client construction', () => {
    const options = simulationRedisSubscriberClientOptions();

    expect(options.lazyConnect).toBe(true);
  });

  it('uses bounded connection and command timeouts', () => {
    const options = simulationRedisSubscriberClientOptions();

    expect(options.connectTimeout).toBe(2_000);
    expect(options.commandTimeout).toBe(1_000);
  });

  it('does not queue or automatically resend unfulfilled commands', () => {
    const options = simulationRedisSubscriberClientOptions();

    expect(options.enableOfflineQueue).toBe(false);
    expect(options.autoResendUnfulfilledCommands).toBe(false);
  });

  it('disables automatic resubscription', () => {
    const options = simulationRedisSubscriberClientOptions();

    expect(options.autoResubscribe).toBe(false);
  });

  it('continues reconnecting with a delay of one second', () => {
    const options = simulationRedisSubscriberClientOptions();

    expect(options.retryStrategy?.(1)).toBe(1_000);
    expect(options.retryStrategy?.(4)).toBe(1_000);
    expect(options.retryStrategy?.(1000)).toBe(1_000);
  });

  it('does not change the reconnect policy of the regular Redis client', () => {
    simulationRedisSubscriberClientOptions();

    const options = simulationRedisClientOptions();

    expect(options.retryStrategy?.(1)).toBe(200);
    expect(options.retryStrategy?.(3)).toBe(200);
    expect(options.retryStrategy?.(4)).toBeNull();
  });
});
