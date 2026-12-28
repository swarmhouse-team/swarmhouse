import Redis from 'ioredis';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { SimulationStoreUnavailableError } from '../../../application/errors/simulation-store-unavailable.error';

import { simulationRedisClientOptions } from './redis-client.options';
import { SimulationRedisConnection } from './simulation-redis.connection';

const REDIS_URL = process.env.SIMULATION_TEST_REDIS_URL;

describe('SimulationRedisConnection', () => {
  const connections: SimulationRedisConnection[] = [];

  function makeConnection(redis: Redis | null) {
    const connection = new SimulationRedisConnection(redis);

    connections.push(connection);

    return connection;
  }

  function makeRedis(url = 'redis://127.0.0.1:6379'): Redis {
    return new Redis(url, simulationRedisClientOptions());
  }

  afterEach(() => {
    for (const connection of connections) {
      connection.onModuleDestroy();
    }

    connections.length = 0;

    vi.restoreAllMocks();
  });

  describe('configuration', () => {
    it('rejects access when Redis is not configured', async () => {
      const connection = makeConnection(null);

      await expect(connection.getClient()).rejects.toBeInstanceOf(SimulationStoreUnavailableError);
    });

    it('does not connect Redis during construction', () => {
      const redis = makeRedis();

      const connectSpy = vi.spyOn(redis, 'connect');

      makeConnection(redis);

      expect(redis.status).toBe('wait');
      expect(connectSpy).not.toHaveBeenCalled();
    });

    it('rejects access after connection is closed', async () => {
      const redis = makeRedis();

      const connection = makeConnection(redis);

      connection.onModuleDestroy();

      await expect(connection.getClient()).rejects.toThrow('Simulation Redis connection is closed');
    });
  });

  describe('connection failures', () => {
    it('wraps connection errors', async () => {
      const redis = makeRedis();

      const originalError = new Error('Connection refused');

      vi.spyOn(redis, 'connect').mockRejectedValueOnce(originalError);

      const connection = makeConnection(redis);

      await expect(connection.getClient()).rejects.toMatchObject({
        name: 'SimulationStoreUnavailableError',
        originalError,
      });
    });

    it('allows another connection attempt after failure', async () => {
      const redis = makeRedis();

      const connectSpy = vi
        .spyOn(redis, 'connect')
        .mockRejectedValueOnce(new Error('First connection failed'))
        .mockRejectedValueOnce(new Error('Second connection failed'));

      const connection = makeConnection(redis);

      await expect(connection.getClient()).rejects.toBeInstanceOf(SimulationStoreUnavailableError);

      await expect(connection.getClient()).rejects.toBeInstanceOf(SimulationStoreUnavailableError);

      expect(connectSpy).toHaveBeenCalledTimes(2);
    });

    it('shares a failed connection attempt between callers', async () => {
      const redis = makeRedis();

      const connectSpy = vi
        .spyOn(redis, 'connect')
        .mockRejectedValueOnce(new Error('Connection failed'));

      const connection = makeConnection(redis);

      const results = await Promise.allSettled([
        connection.getClient(),
        connection.getClient(),
        connection.getClient(),
      ]);

      expect(connectSpy).toHaveBeenCalledTimes(1);

      for (const result of results) {
        expect(result.status).toBe('rejected');

        if (result.status === 'rejected') {
          expect(result.reason).toBeInstanceOf(SimulationStoreUnavailableError);
        }
      }
    });
  });

  describe.skipIf(!REDIS_URL)('real Redis connection', () => {
    it('connects on the first request', async () => {
      const redis = makeRedis(REDIS_URL);

      const connection = makeConnection(redis);

      expect(redis.status).toBe('wait');

      const client = await connection.getClient();

      expect(client).toBe(redis);
      expect(client.status).toBe('ready');
      expect(await client.ping()).toBe('PONG');
    });

    it('reuses an established connection', async () => {
      const redis = makeRedis(REDIS_URL);

      const connectSpy = vi.spyOn(redis, 'connect');

      const connection = makeConnection(redis);

      const first = await connection.getClient();
      const second = await connection.getClient();

      expect(first).toBe(second);
      expect(connectSpy).toHaveBeenCalledTimes(1);
    });

    it('uses one connection attempt for concurrent requests', async () => {
      const redis = makeRedis(REDIS_URL);

      const connectSpy = vi.spyOn(redis, 'connect');

      const connection = makeConnection(redis);

      const clients = await Promise.all([
        connection.getClient(),
        connection.getClient(),
        connection.getClient(),
        connection.getClient(),
        connection.getClient(),
      ]);

      expect(connectSpy).toHaveBeenCalledTimes(1);

      for (const client of clients) {
        expect(client).toBe(redis);
        expect(client.status).toBe('ready');
      }
    });

    it('connects successfully after a failed attempt', async () => {
      const redis = makeRedis(REDIS_URL);

      const connectSpy = vi
        .spyOn(redis, 'connect')
        .mockRejectedValueOnce(new Error('Temporary connection failure'));

      const connection = makeConnection(redis);

      await expect(connection.getClient()).rejects.toBeInstanceOf(SimulationStoreUnavailableError);

      const client = await connection.getClient();

      expect(connectSpy).toHaveBeenCalledTimes(2);
      expect(client.status).toBe('ready');
      expect(await client.ping()).toBe('PONG');
    });

    it('reconnects after an established connection ends', async () => {
      const redis = makeRedis(REDIS_URL);

      const connection = makeConnection(redis);

      await connection.getClient();

      redis.disconnect();

      await expect
        .poll(() => redis.status, {
          timeout: 2_000,
          interval: 20,
        })
        .toBe('end');

      const client = await connection.getClient();

      expect(client.status).toBe('ready');
      expect(await client.ping()).toBe('PONG');
    });

    it('disconnects Redis on module destruction', async () => {
      const redis = makeRedis(REDIS_URL);

      const connection = makeConnection(redis);

      await connection.getClient();

      connection.onModuleDestroy();

      await expect
        .poll(() => redis.status, {
          timeout: 2_000,
          interval: 20,
        })
        .toBe('end');

      await expect(connection.getClient()).rejects.toBeInstanceOf(SimulationStoreUnavailableError);
    });

    it('allows repeated module destruction', async () => {
      const redis = makeRedis(REDIS_URL);

      const connection = makeConnection(redis);

      await connection.getClient();

      expect(() => {
        connection.onModuleDestroy();
        connection.onModuleDestroy();
      }).not.toThrow();
    });
  });
});
