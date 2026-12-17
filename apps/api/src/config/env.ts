import { z } from 'zod';

const KEY_PREFIX = /^[A-Za-z0-9:._-]{1,64}$/;
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'должен начинаться с postgresql://'),
  /** Секрет подписи JWT. */
  JWT_ACCESS_SECRET: z.string().min(1),
  /** Время жизни access-токена (формат ms: 15m, 1h, ...). */
  JWT_ACCESS_TTL: z.string().min(1).default('15m'),
  CACHE_DRIVER: z.enum(['memory', 'redis']),
  REDIS_URL: z.string().optional(),
  CACHE_KEY_PREFIX: z.string().optional(),
  CACHE_MEMORY_MAX_ENTRIES: z.string().optional(),
  /** simulation runtime */
  SIMULATION_REDIS_URL: z.string().optional(),
  SIMULATION_KEY_PREFIX: z.string().default('simulation-runtime:'),
  SIMULATION_LOCK_TTL_MS: z.string().default('10000'),
  SIMULATION_HEARTBEAT_TTL_MS: z.string().default('15000'),
  SIMULATION_TICK_INTERVAL_MS: z.string().default('1000'),
  SIMULATION_CARGO_HANDLING_TICKS: z.string().default('2'),
  SIMULATION_MAX_SEARCH_TICKS: z.string().default('100'),
});

export interface Env {
  NODE_ENV: 'development' | 'test' | 'production';
  API_PORT: number;
  DATABASE_URL: string;
  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL: string;
  CACHE_DRIVER: 'memory' | 'redis';
  REDIS_URL?: string;
  CACHE_KEY_PREFIX?: string;
  CACHE_MEMORY_MAX_ENTRIES?: number;
  SIMULATION_REDIS_URL?: string;
  SIMULATION_KEY_PREFIX: string;
  SIMULATION_LOCK_TTL_MS: number;
  SIMULATION_HEARTBEAT_TTL_MS: number;
  SIMULATION_TICK_INTERVAL_MS: number;
  SIMULATION_CARGO_HANDLING_TICKS: number;
  SIMULATION_MAX_SEARCH_TICKS: number;
}

/** Передаётся в `ConfigModule.forRoot({ validate })`: приложение не стартует с битым окружением. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);

  if (!result.success) {
    throw new Error(`Некорректные переменные окружения:\n${z.prettifyError(result.error)}`);
  }

  const parsed = result.data;

  const simulationConfig = {
    ...(parsed.SIMULATION_REDIS_URL !== undefined
      ? {
          SIMULATION_REDIS_URL: parseRedisUrl(parsed.SIMULATION_REDIS_URL, 'SIMULATION_REDIS_URL'),
        }
      : {}),
    SIMULATION_KEY_PREFIX: parseKeyPrefix(parsed.SIMULATION_KEY_PREFIX, 'SIMULATION_KEY_PREFIX'),
    SIMULATION_LOCK_TTL_MS: parseSimulationLockTtl(parsed.SIMULATION_LOCK_TTL_MS),
    SIMULATION_HEARTBEAT_TTL_MS: parsePositiveInteger(
      parsed.SIMULATION_HEARTBEAT_TTL_MS,
      'SIMULATION_HEARTBEAT_TTL_MS',
    ),
    SIMULATION_TICK_INTERVAL_MS: parseSimulationTickInterval(parsed.SIMULATION_TICK_INTERVAL_MS),
    SIMULATION_CARGO_HANDLING_TICKS: parsePositiveInteger(
      parsed.SIMULATION_CARGO_HANDLING_TICKS,
      'SIMULATION_CARGO_HANDLING_TICKS',
    ),
    SIMULATION_MAX_SEARCH_TICKS: parsePositiveInteger(
      parsed.SIMULATION_MAX_SEARCH_TICKS,
      'SIMULATION_MAX_SEARCH_TICKS',
    ),
  };
  if (
    simulationConfig.SIMULATION_HEARTBEAT_TTL_MS <= simulationConfig.SIMULATION_TICK_INTERVAL_MS
  ) {
    throw cacheConfigError(
      'SIMULATION_HEARTBEAT_TTL_MS must be greater than SIMULATION_TICK_INTERVAL_MS',
    );
  }
  if (parsed.CACHE_DRIVER === 'memory') {
    return {
      NODE_ENV: parsed.NODE_ENV,
      API_PORT: parsed.API_PORT,
      DATABASE_URL: parsed.DATABASE_URL,
      JWT_ACCESS_SECRET: parsed.JWT_ACCESS_SECRET,
      JWT_ACCESS_TTL: parsed.JWT_ACCESS_TTL,
      CACHE_DRIVER: 'memory',
      CACHE_MEMORY_MAX_ENTRIES: parseMaxEntries(parsed.CACHE_MEMORY_MAX_ENTRIES),
      ...simulationConfig,
    };
  }

  return {
    NODE_ENV: parsed.NODE_ENV,
    API_PORT: parsed.API_PORT,
    DATABASE_URL: parsed.DATABASE_URL,
    JWT_ACCESS_SECRET: parsed.JWT_ACCESS_SECRET,
    JWT_ACCESS_TTL: parsed.JWT_ACCESS_TTL,
    CACHE_DRIVER: 'redis',
    REDIS_URL: parseRedisUrl(parsed.REDIS_URL),
    CACHE_KEY_PREFIX: parseKeyPrefix(parsed.CACHE_KEY_PREFIX),
    ...simulationConfig,
  };
}

function parseMaxEntries(value: string | undefined): number {
  if (value === undefined || value.length === 0) {
    throw cacheConfigError('CACHE_MEMORY_MAX_ENTRIES is required');
  }
  if (!POSITIVE_INTEGER.test(value)) {
    throw cacheConfigError('CACHE_MEMORY_MAX_ENTRIES is invalid');
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw cacheConfigError('CACHE_MEMORY_MAX_ENTRIES is invalid');
  }
  return parsed;
}

function parseRedisUrl(value: string | undefined, variableName = 'REDIS_URL'): string {
  if (value === undefined || value.length === 0) {
    throw cacheConfigError(`${variableName} is required`);
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw cacheConfigError(`${variableName} is invalid`);
  }

  if ((url.protocol !== 'redis:' && url.protocol !== 'rediss:') || url.hostname.length === 0) {
    throw cacheConfigError(`${variableName} is invalid`);
  }

  return value;
}

function parseKeyPrefix(value: string | undefined, variableName = 'CACHE_KEY_PREFIX'): string {
  if (value === undefined || value.length === 0) {
    throw cacheConfigError(`${variableName} is required`);
  }

  if (!KEY_PREFIX.test(value)) {
    throw cacheConfigError(`${variableName} is invalid`);
  }

  return value;
}

function cacheConfigError(message: string): Error {
  return new Error(`Некорректные переменные окружения:\n${message}`);
}

function parseSimulationLockTtl(value: string): number {
  return parsePositiveInteger(value, 'SIMULATION_LOCK_TTL_MS');
}

function parseSimulationTickInterval(value: string): number {
  if (!POSITIVE_INTEGER.test(value)) {
    throw cacheConfigError('SIMULATION_TICK_INTERVAL_MS is invalid');
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed > 2_147_483_647) {
    throw cacheConfigError('SIMULATION_TICK_INTERVAL_MS is invalid');
  }

  return parsed;
}

function parsePositiveInteger(value: string, variableName: string): number {
  if (!POSITIVE_INTEGER.test(value)) {
    throw cacheConfigError(`${variableName} is invalid`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed)) {
    throw cacheConfigError(`${variableName} is invalid`);
  }

  return parsed;
}
