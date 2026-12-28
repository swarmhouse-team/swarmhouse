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
    expect(parsed.SIMULATION_HEARTBEAT_TTL_MS).toBe(15_000);
    expect(parsed.SIMULATION_TICK_INTERVAL_MS).toBe(1_000);
    expect(parsed.SIMULATION_CARGO_HANDLING_TICKS).toBe(2);
    expect(parsed.SIMULATION_MAX_SEARCH_TICKS).toBe(100);
  });

  it('accepts custom simulation settings', () => {
    const parsed = validateEnv({
      ...MEMORY_ENV,
      SIMULATION_REDIS_URL: 'redis://localhost:6379/0',
      SIMULATION_KEY_PREFIX: 'robots:simulation:',
      SIMULATION_LOCK_TTL_MS: '30000',
      SIMULATION_TICK_INTERVAL_MS: '500',
      SIMULATION_CARGO_HANDLING_TICKS: '5',
      SIMULATION_MAX_SEARCH_TICKS: '200',
      SIMULATION_HEARTBEAT_TTL_MS: '45000',
    });

    expect(parsed.SIMULATION_REDIS_URL).toBe('redis://localhost:6379/0');
    expect(parsed.SIMULATION_KEY_PREFIX).toBe('robots:simulation:');
    expect(parsed.SIMULATION_LOCK_TTL_MS).toBe(30_000);
    expect(parsed.SIMULATION_HEARTBEAT_TTL_MS).toBe(45_000);
    expect(parsed.SIMULATION_TICK_INTERVAL_MS).toBe(500);
    expect(parsed.SIMULATION_CARGO_HANDLING_TICKS).toBe(5);
    expect(parsed.SIMULATION_MAX_SEARCH_TICKS).toBe(200);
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
      SIMULATION_TICK_INTERVAL_MS: '2000',
      SIMULATION_CARGO_HANDLING_TICKS: '3',
      SIMULATION_MAX_SEARCH_TICKS: '150',
    });

    expect(parsed.REDIS_URL).toBe('redis://cache:6379/0');
    expect(parsed.CACHE_KEY_PREFIX).toBe('cache:');
    expect(parsed.SIMULATION_REDIS_URL).toBe('redis://simulation:6379/0');
    expect(parsed.SIMULATION_KEY_PREFIX).toBe('simulation-runtime:');
    expect(parsed.SIMULATION_TICK_INTERVAL_MS).toBe(2_000);
    expect(parsed.SIMULATION_CARGO_HANDLING_TICKS).toBe(3);
    expect(parsed.SIMULATION_MAX_SEARCH_TICKS).toBe(150);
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
    expect(parsed.SIMULATION_TICK_INTERVAL_MS).toBe(1_000);
    expect(parsed.SIMULATION_CARGO_HANDLING_TICKS).toBe(2);
    expect(parsed.SIMULATION_MAX_SEARCH_TICKS).toBe(100);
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

  it.each(['', '0', '-100', '1.5', 'abc', '1e5', '9007199254740992'])(
    'rejects invalid simulation heartbeat ttl: %s',
    (ttl) => {
      expect(() =>
        validateEnv({
          ...MEMORY_ENV,
          SIMULATION_HEARTBEAT_TTL_MS: ttl,
        }),
      ).toThrow('SIMULATION_HEARTBEAT_TTL_MS is invalid');
    },
  );

  it.each(['999', '1000'])('rejects heartbeat ttl not greater than tick interval: %s', (ttl) => {
    expect(() =>
      validateEnv({
        ...MEMORY_ENV,
        SIMULATION_TICK_INTERVAL_MS: '1000',
        SIMULATION_HEARTBEAT_TTL_MS: ttl,
      }),
    ).toThrow('SIMULATION_HEARTBEAT_TTL_MS must be greater than SIMULATION_TICK_INTERVAL_MS');
  });

  it.each(['1', '2147483647'])('accepts simulation tick interval boundary: %s', (interval) => {
    const parsed = validateEnv({
      ...MEMORY_ENV,
      SIMULATION_TICK_INTERVAL_MS: interval,
      SIMULATION_HEARTBEAT_TTL_MS: '2147483648',
    });

    expect(parsed.SIMULATION_TICK_INTERVAL_MS).toBe(Number(interval));
  });

  it.each(['', '0', '-100', '1.5', 'abc', '1e5', ' 1000', '2147483648', '9007199254740992'])(
    'rejects invalid simulation tick interval: %s',
    (interval) => {
      expect(() =>
        validateEnv({
          ...MEMORY_ENV,
          SIMULATION_TICK_INTERVAL_MS: interval,
        }),
      ).toThrow('SIMULATION_TICK_INTERVAL_MS is invalid');
    },
  );

  describe.each(['SIMULATION_CARGO_HANDLING_TICKS', 'SIMULATION_MAX_SEARCH_TICKS'] as const)(
    '%s',
    (variableName) => {
      it.each(['1', '9007199254740991'])('accepts positive safe integer boundary: %s', (value) => {
        const parsed = validateEnv({
          ...MEMORY_ENV,
          [variableName]: value,
        });

        expect(parsed[variableName]).toBe(Number(value));
      });

      it.each(['', '0', '-1', '1.5', 'abc', '1e5', ' 100', '01', '9007199254740992'])(
        'rejects invalid value: %s',
        (value) => {
          expect(() =>
            validateEnv({
              ...MEMORY_ENV,
              [variableName]: value,
            }),
          ).toThrow(`${variableName} is invalid`);
        },
      );
    },
  );
});
