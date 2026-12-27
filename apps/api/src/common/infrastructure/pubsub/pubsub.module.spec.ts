import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateEnv } from '../../../config/env';
import { PubSubPort } from '../../application/pubsub.port';
import { PubSubError } from './pubsub.error';
import { PubSubModule } from './pubsub.module';

const state = vi.hoisted(() => ({
  clients: [] as { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[],
}));
vi.mock('ioredis', () => ({
  default: class {
    connect = vi.fn(async () => undefined);
    disconnect = vi.fn();
    constructor() {
      state.clients.push(this);
    }
    on() {
      return this;
    }
    off() {
      return this;
    }
    subscribe = vi.fn(async () => 1);
    unsubscribe = vi.fn(async () => 0);
    publish = vi.fn(async () => 0);
  },
}));

describe('PubSubModule', () => {
  afterEach(() => {
    state.clients.length = 0;
  });
  it('creates two clients and starts and stops them regardless of CACHE_DRIVER', async () => {
    const ref = await Test.createTestingModule({
      imports: [
        config({
          CACHE_DRIVER: 'memory',
          CACHE_MEMORY_MAX_ENTRIES: '3',
          REDIS_URL: 'redis://localhost:6379',
        }),
        PubSubModule,
      ],
    }).compile();
    expect(state.clients).toHaveLength(2);
    expect(state.clients[0]?.connect).not.toHaveBeenCalled();
    await ref.init();
    expect(state.clients.every((client) => client.connect.mock.calls.length === 1)).toBe(true);
    expect(ref.get(PubSubPort)).toBeDefined();
    await ref.close();
    expect(state.clients.every((client) => client.disconnect.mock.calls.length === 1)).toBe(true);
  });
  it('fails clearly when REDIS_URL is absent without creating clients', async () => {
    await expect(
      Test.createTestingModule({ imports: [ConfigModule, PubSubModule] })
        .overrideProvider(ConfigService)
        .useValue({ get: () => undefined })
        .compile(),
    ).rejects.toThrow(PubSubError);
    expect(state.clients).toHaveLength(0);
  });
});

function config(values: Record<string, string>) {
  return ConfigModule.forRoot({
    ignoreEnvFile: true,
    ignoreEnvVars: true,
    validate: () =>
      validateEnv({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://localhost:5432/robots',
        JWT_ACCESS_SECRET: 'test-secret',
        ...values,
      }),
  });
}
