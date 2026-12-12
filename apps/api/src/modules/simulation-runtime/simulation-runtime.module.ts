import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import Redis from 'ioredis';

import type { Env } from '../../config/env';

import { NestjsLogger, provideLogger } from '../../common/infrastructure/nestjs-logger';

import { UuidV7IdGenerator } from '../../common/infrastructure/uuid-v7-id-generator';

import { WarehouseModule } from '../warehouse/warehouse.module';

import { WarehouseAccess } from '../warehouse/application/warehouse-access';
import { GetWarehouseMap } from '../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';

import { SimulationStateStore, SimulationRunnerPort } from './application/ports';
import { SimulationLockService } from './application/services';
import { StartSimulation, PauseSimulation, StopSimulation } from './application/commands';

import { simulationRedisClientOptions } from './infrastructure/redis/redis-client.options';
import { SimulationRedisConnection } from './infrastructure/redis/simulation-redis.connection';
import { RedisSimulationStateStore } from './infrastructure/redis/redis-simulation-state.store';

import { SimulationRunner } from './infrastructure/runner/simulation-runner';
import { SIMULATION_OWNER_INSTANCE_ID } from './infrastructure/runner/simulation-owner-instance-id';

@Module({
  imports: [ConfigModule, WarehouseModule],

  providers: [
    {
      provide: UuidV7IdGenerator,
      inject: [],
      useFactory: () => new UuidV7IdGenerator(),
    },

    provideLogger('SimulationRuntime'),

    {
      provide: SIMULATION_OWNER_INSTANCE_ID,
      inject: [UuidV7IdGenerator],
      useFactory: (ids: UuidV7IdGenerator): string => ids.next(),
    },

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

        return new RedisSimulationStateStore(() => connection.getClient(), keyPrefix, lockTtlMs);
      },
    },

    {
      provide: SimulationRunner,

      inject: [
        SimulationStateStore,
        UuidV7IdGenerator,
        NestjsLogger,
        SIMULATION_OWNER_INSTANCE_ID,
        ConfigService,
      ],

      useFactory: (
        store: SimulationStateStore,
        ids: UuidV7IdGenerator,
        logger: NestjsLogger,
        ownerInstanceId: string,
        config: ConfigService<Env, true>,
      ): SimulationRunner => {
        const tickIntervalMs = config.get('SIMULATION_TICK_INTERVAL_MS', { infer: true });

        return new SimulationRunner(store, ids, logger, ownerInstanceId, tickIntervalMs);
      },
    },
    {
      provide: SimulationRunnerPort,
      useExisting: SimulationRunner,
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

    {
      provide: StartSimulation,

      inject: [
        WarehouseAccess,
        GetWarehouseMap,
        SimulationStateStore,
        SimulationLockService,
        SimulationRunnerPort,
        UuidV7IdGenerator,
        NestjsLogger,
        SIMULATION_OWNER_INSTANCE_ID,
        ConfigService,
      ],

      useFactory: (
        warehouseAccess: WarehouseAccess,
        getWarehouseMap: GetWarehouseMap,
        store: SimulationStateStore,
        lock: SimulationLockService,
        runner: SimulationRunnerPort,
        ids: UuidV7IdGenerator,
        logger: NestjsLogger,
        ownerInstanceId: string,
        config: ConfigService<Env, true>,
      ): StartSimulation => {
        return new StartSimulation(
          warehouseAccess,
          getWarehouseMap,
          store,
          lock,
          runner,
          ids,
          logger,
          ownerInstanceId,
          {
            cargoHandlingTicks: config.get('SIMULATION_CARGO_HANDLING_TICKS', { infer: true }),
            maxSearchTicks: config.get('SIMULATION_MAX_SEARCH_TICKS', { infer: true }),
          },
        );
      },
    },
    {
      provide: PauseSimulation,

      inject: [
        WarehouseAccess,
        SimulationStateStore,
        SimulationLockService,
        SimulationRunnerPort,
        NestjsLogger,
      ],

      useFactory: (
        warehouseAccess: WarehouseAccess,
        store: SimulationStateStore,
        lock: SimulationLockService,
        runner: SimulationRunnerPort,
        logger: NestjsLogger,
      ): PauseSimulation => {
        return new PauseSimulation(warehouseAccess, store, lock, runner, logger);
      },
    },

    {
      provide: StopSimulation,

      inject: [
        WarehouseAccess,
        SimulationStateStore,
        SimulationLockService,
        SimulationRunnerPort,
        NestjsLogger,
      ],

      useFactory: (
        warehouseAccess: WarehouseAccess,
        store: SimulationStateStore,
        lock: SimulationLockService,
        runner: SimulationRunnerPort,
        logger: NestjsLogger,
      ): StopSimulation => {
        return new StopSimulation(warehouseAccess, store, lock, runner, logger);
      },
    },
  ],

  exports: [SimulationStateStore],
})
export class SimulationRuntimeModule {}
