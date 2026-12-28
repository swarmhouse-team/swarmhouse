import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import Redis from 'ioredis';

import type { Env } from '../../config/env';

import { NestjsLogger, provideLogger } from '../../common/infrastructure/nestjs-logger';

import { UuidV7IdGenerator } from '../../common/infrastructure/uuid-v7-id-generator';

import { SimulationStateStore } from './application/ports';
import { SimulationLockService } from './application/services';

import {
  RedisSimulationStateStore,
  simulationRedisClientOptions,
  SimulationRedisConnection,
} from './infrastructure/redis';

@Module({
  imports: [ConfigModule],

  providers: [
    {
      provide: UuidV7IdGenerator,
      inject: [],
      useFactory: () => new UuidV7IdGenerator(),
    },

    provideLogger('SimulationRuntime'),

    {
      provide: SimulationRedisConnection,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): SimulationRedisConnection => {
        const url = config.get('SIMULATION_REDIS_URL', {
          infer: true,
        });

        const redis = url ? new Redis(url, simulationRedisClientOptions()) : null;

        return new SimulationRedisConnection(redis);
      },
    },

    {
      provide: SimulationStateStore,
      inject: [ConfigService, SimulationRedisConnection],
      useFactory: (
        config: ConfigService<Env, true>,
        connection: SimulationRedisConnection,
      ): SimulationStateStore => {
        const keyPrefix = config.get('SIMULATION_KEY_PREFIX', {
          infer: true,
        });

        const lockTtlMs = config.get('SIMULATION_LOCK_TTL_MS', {
          infer: true,
        });

        const heartbeatTtlMs = config.get('SIMULATION_HEARTBEAT_TTL_MS', {
          infer: true,
        });

        return new RedisSimulationStateStore(
          () => connection.getClient(),
          keyPrefix,
          lockTtlMs,
          heartbeatTtlMs,
        );
      },
    },

    {
      provide: SimulationLockService,
      inject: [SimulationStateStore, UuidV7IdGenerator, NestjsLogger],
      useFactory: (
        store: SimulationStateStore,
        ids: UuidV7IdGenerator,
        logger: NestjsLogger,
      ): SimulationLockService => {
        return new SimulationLockService(store, ids, logger);
      },
    },
  ],

  exports: [SimulationRedisConnection, SimulationStateStore, SimulationLockService],
})
export class SimulationStateModule {}
