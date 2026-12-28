import type { RedisOptions } from 'ioredis';

const CONNECT_TIMEOUT_MS = 2_000;
const COMMAND_TIMEOUT_MS = 1_000;
const RECONNECT_DELAY_MS = 200;
const MAX_RECONNECTS = 3;

export function simulationRedisClientOptions(): RedisOptions {
  return {
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    commandTimeout: COMMAND_TIMEOUT_MS,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    autoResendUnfulfilledCommands: false,
    reconnectOnError: null,
    maxLoadingRetryTime: CONNECT_TIMEOUT_MS,
    retryStrategy(times: number): number | null {
      if (times > MAX_RECONNECTS) {
        return null;
      }

      return RECONNECT_DELAY_MS;
    },
  };
}
