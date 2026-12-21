import type { RedisOptions } from 'ioredis';

import { simulationRedisClientOptions } from './redis-client.options';

const SUBSCRIBER_RECONNECT_DELAY_MS = 1_000;

export function simulationRedisSubscriberClientOptions(): RedisOptions {
  return {
    ...simulationRedisClientOptions(),

    autoResubscribe: false,

    retryStrategy(): number {
      return SUBSCRIBER_RECONNECT_DELAY_MS;
    },
  };
}
