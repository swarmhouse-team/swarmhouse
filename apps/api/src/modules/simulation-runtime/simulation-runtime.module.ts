import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import Redis from 'ioredis';

import type { Env } from '../../config/env';

import { SimulationStateStore } from './application/ports/simulation-state.store';

import { simulationRedisClientOptions } from './infrastructure/redis/redis-client.options';

import { SimulationRedisConnection } from './infrastructure/redis/simulation-redis.connection';

import { RedisSimulationStateStore } from './infrastructure/redis/redis-simulation-state.store';

import { WarehouseModule } from '../warehouse/warehouse.module';

@Module({
  imports: [ConfigModule, WarehouseModule],

  providers: [
    {
      provide: SimulationRedisConnection,

      inject: [ConfigService],

      useFactory: (config: ConfigService<Env, true>): SimulationRedisConnection => {
        const url = config.get('SIMULATION_REDIS_URL', { infer: true });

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
        const keyPrefix = config.get('SIMULATION_KEY_PREFIX', { infer: true });

        const lockTtlMs = config.get('SIMULATION_LOCK_TTL_MS', { infer: true });

        return new RedisSimulationStateStore(() => connection.getClient(), keyPrefix, lockTtlMs);
      },
    },
  ],

  exports: [SimulationStateStore],
})
export class SimulationRuntimeModule {}
