import { describe, expect, it } from 'vitest';

import { validateEnv } from './env';

const BASE = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://localhost:5432/robots',
  JWT_ACCESS_SECRET: 'test-secret',
};

describe('validateEnv cache', () => {
  it('requires an explicit memory limit and ignores a redis url', () => {
    expect(
      validateEnv({ ...BASE, CACHE_DRIVER: 'memory', CACHE_MEMORY_MAX_ENTRIES: '25' }),
    ).toEqual(expect.objectContaining({ CACHE_DRIVER: 'memory', CACHE_MEMORY_MAX_ENTRIES: 25 }));

    const secret = 'redis://user:super-secret@cache:6379/0';
    const parsed = validateEnv({
      ...BASE,
      CACHE_DRIVER: 'memory',
      CACHE_MEMORY_MAX_ENTRIES: '25',
      REDIS_URL: secret,
    });
    expect(parsed.CACHE_DRIVER).toBe('memory');
    expect(parsed.REDIS_URL).toBeUndefined();
  });

  it('requires a redis url and prefix only for the redis driver', () => {
    expect(
      validateEnv({
        ...BASE,
        CACHE_DRIVER: 'redis',
        REDIS_URL: 'rediss://cache.internal:6380/1',
        CACHE_KEY_PREFIX: 'robots:',
        CACHE_MEMORY_MAX_ENTRIES: 'nope',
      }),
    ).toEqual(
      expect.objectContaining({
        CACHE_DRIVER: 'redis',
        REDIS_URL: 'rediss://cache.internal:6380/1',
        CACHE_KEY_PREFIX: 'robots:',
      }),
    );
  });

  it('rejects invalid cache settings without printing the redis url', () => {
    const secret = 'http://user:super-secret@cache:6379/0';

    expect(() => validateEnv({ ...BASE, CACHE_DRIVER: 'memory' })).toThrow(
      'CACHE_MEMORY_MAX_ENTRIES is required',
    );
    expect(() =>
      validateEnv({ ...BASE, CACHE_DRIVER: 'memory', CACHE_MEMORY_MAX_ENTRIES: '0' }),
    ).toThrow('CACHE_MEMORY_MAX_ENTRIES is invalid');
    expect(() =>
      validateEnv({ ...BASE, CACHE_DRIVER: 'redis', CACHE_KEY_PREFIX: 'robots:' }),
    ).toThrow('REDIS_URL is required');

    const invalidUrl = () =>
      validateEnv({
        ...BASE,
        CACHE_DRIVER: 'redis',
        REDIS_URL: secret,
        CACHE_KEY_PREFIX: 'robots:',
      });
    expect(invalidUrl).toThrow('REDIS_URL is invalid');
    expect(messageOf(invalidUrl)).not.toContain('super-secret');
    expect(messageOf(invalidUrl)).not.toContain(secret);

    expect(() =>
      validateEnv({
        ...BASE,
        CACHE_DRIVER: 'redis',
        REDIS_URL: 'redis://localhost:6379/0',
      }),
    ).toThrow('CACHE_KEY_PREFIX is required');
  });
});

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : '';
  }
  return '';
}
describe('validateEnv simulation runtime', () => {
  const MEMORY_ENV = {
    ...BASE,
    CACHE_DRIVER: 'memory',
    CACHE_MEMORY_MAX_ENTRIES: '25',
  };

  it('uses default simulation settings', () => {
    const parsed = validateEnv(MEMORY_ENV);

    expect(parsed.SIMULATION_REDIS_URL).toBeUndefined();
    expect(parsed.SIMULATION_KEY_PREFIX).toBe('simulation-runtime:');
    expect(parsed.SIMULATION_LOCK_TTL_MS).toBe(10_000);
  });

  it('accepts custom simulation settings', () => {
    const parsed = validateEnv({
      ...MEMORY_ENV,
      SIMULATION_REDIS_URL: 'redis://localhost:6379/0',
      SIMULATION_KEY_PREFIX: 'robots:simulation:',
      SIMULATION_LOCK_TTL_MS: '30000',
    });

    expect(parsed.SIMULATION_REDIS_URL).toBe('redis://localhost:6379/0');
    expect(parsed.SIMULATION_KEY_PREFIX).toBe('robots:simulation:');
    expect(parsed.SIMULATION_LOCK_TTL_MS).toBe(30_000);
  });

  it('accepts a secure redis url', () => {
    const parsed = validateEnv({
      ...MEMORY_ENV,
      SIMULATION_REDIS_URL: 'rediss://redis.internal:6380/1',
    });

    expect(parsed.SIMULATION_REDIS_URL).toBe('rediss://redis.internal:6380/1');
  });

  it('keeps cache and simulation redis settings independent', () => {
    const parsed = validateEnv({
      ...MEMORY_ENV,
      REDIS_URL: 'redis://cache:6379/0',
      SIMULATION_REDIS_URL: 'redis://simulation:6379/0',
    });

    expect(parsed.CACHE_DRIVER).toBe('memory');
    expect(parsed.REDIS_URL).toBeUndefined();
    expect(parsed.SIMULATION_REDIS_URL).toBe('redis://simulation:6379/0');
  });

  it('supports redis cache and simulation simultaneously', () => {
    const parsed = validateEnv({
      ...BASE,
      CACHE_DRIVER: 'redis',
      REDIS_URL: 'redis://cache:6379/0',
      CACHE_KEY_PREFIX: 'cache:',
      SIMULATION_REDIS_URL: 'redis://simulation:6379/0',
    });

    expect(parsed.REDIS_URL).toBe('redis://cache:6379/0');
    expect(parsed.CACHE_KEY_PREFIX).toBe('cache:');
    expect(parsed.SIMULATION_REDIS_URL).toBe('redis://simulation:6379/0');
    expect(parsed.SIMULATION_KEY_PREFIX).toBe('simulation-runtime:');
  });

  it('does not require a simulation url for the redis cache driver', () => {
    const parsed = validateEnv({
      ...BASE,
      CACHE_DRIVER: 'redis',
      REDIS_URL: 'redis://localhost:6379/0',
      CACHE_KEY_PREFIX: 'cache:',
    });

    expect(parsed.SIMULATION_REDIS_URL).toBeUndefined();
    expect(parsed.SIMULATION_LOCK_TTL_MS).toBe(10_000);
  });

  it('rejects an empty simulation redis url', () => {
    expect(() =>
      validateEnv({
        ...MEMORY_ENV,
        SIMULATION_REDIS_URL: '',
      }),
    ).toThrow('SIMULATION_REDIS_URL is required');
  });

  it.each(['localhost:6379', 'http://localhost:6379', 'redis://', 'invalid-url'])(
    'rejects invalid simulation redis url: %s',
    (url) => {
      expect(() =>
        validateEnv({
          ...MEMORY_ENV,
          SIMULATION_REDIS_URL: url,
        }),
      ).toThrow('SIMULATION_REDIS_URL is invalid');
    },
  );

  it('does not expose credentials in configuration errors', () => {
    const secret = 'http://user:super-secret@redis:6379/0';

    const invalidUrl = () =>
      validateEnv({
        ...MEMORY_ENV,
        SIMULATION_REDIS_URL: secret,
      });

    expect(invalidUrl).toThrow('SIMULATION_REDIS_URL is invalid');
    expect(messageOf(invalidUrl)).not.toContain('super-secret');
    expect(messageOf(invalidUrl)).not.toContain(secret);
  });

  it('rejects an empty simulation key prefix', () => {
    expect(() =>
      validateEnv({
        ...MEMORY_ENV,
        SIMULATION_KEY_PREFIX: '',
      }),
    ).toThrow('SIMULATION_KEY_PREFIX is required');
  });

  it.each(['invalid prefix', 'invalid/prefix', 'a'.repeat(65)])(
    'rejects invalid simulation key prefix: %s',
    (prefix) => {
      expect(() =>
        validateEnv({
          ...MEMORY_ENV,
          SIMULATION_KEY_PREFIX: prefix,
        }),
      ).toThrow('SIMULATION_KEY_PREFIX is invalid');
    },
  );

  it.each(['', '0', '-100', '1.5', 'abc', '1e5', '9007199254740992'])(
    'rejects invalid simulation lock ttl: %s',
    (ttl) => {
      expect(() =>
        validateEnv({
          ...MEMORY_ENV,
          SIMULATION_LOCK_TTL_MS: ttl,
        }),
      ).toThrow('SIMULATION_LOCK_TTL_MS is invalid');
    },
  );
});
