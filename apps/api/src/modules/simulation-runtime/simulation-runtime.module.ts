import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { Env } from '../../config/env';
import { NestjsLogger, provideLogger } from '../../common/infrastructure/nestjs-logger';
import { UuidV7IdGenerator } from '../../common/infrastructure/uuid-v7-id-generator';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { SimulationStateModule } from './simulation-state.module';
import { WarehouseAccess } from '../warehouse/application/warehouse-access';
import { WarehouseLifecycleLock } from '../warehouse/application/ports/system/warehouse-lifecycle-lock';
import { GetWarehouseMap } from '../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';
import {
  SimulationStateStore,
  SimulationRunnerPort,
  SimulationExecutionEventsPublisher,
} from './application/ports';
import { SimulationLockService } from './application/services';
import { StartSimulation, PauseSimulation, StopSimulation } from './application/commands';
import {
  RedisSimulationExecutionEventsPublisher,
  RedisSimulationExecutionEventsSubscriber,
  simulationRedisSubscriberClientOptions,
  SimulationRedisConnection,
} from './infrastructure/redis';
import { SimulationRunner } from './infrastructure/runner/simulation-runner';
import { SIMULATION_OWNER_INSTANCE_ID } from './infrastructure/runner/simulation-owner-instance-id';
import { SimulationController } from './presentation/http/simulation.controller';

function getExecutionEventsChannel(config: ConfigService<Env, true>): string {
  const keyPrefix = config.get('SIMULATION_KEY_PREFIX', {
    infer: true,
  });

  return `${keyPrefix.replace(/:+$/, '')}:execution-events`;
}

@Module({
  imports: [ConfigModule, WarehouseModule, SimulationStateModule],
  controllers: [SimulationController],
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
      provide: SimulationExecutionEventsPublisher,

      inject: [ConfigService, SimulationRedisConnection],

      useFactory: (
        config: ConfigService<Env, true>,
        connection: SimulationRedisConnection,
      ): SimulationExecutionEventsPublisher => {
        return new RedisSimulationExecutionEventsPublisher(
          () => connection.getClient(),
          getExecutionEventsChannel(config),
        );
      },
    },

    {
      provide: RedisSimulationExecutionEventsSubscriber,

      inject: [ConfigService, SimulationRunnerPort, NestjsLogger, SIMULATION_OWNER_INSTANCE_ID],

      useFactory: (
        config: ConfigService<Env, true>,
        runner: SimulationRunnerPort,
        logger: NestjsLogger,
        ownerInstanceId: string,
      ): RedisSimulationExecutionEventsSubscriber => {
        const url = config.get('SIMULATION_REDIS_URL', {
          infer: true,
        });

        const redis = url ? new Redis(url, simulationRedisSubscriberClientOptions()) : null;

        return new RedisSimulationExecutionEventsSubscriber(
          redis,
          getExecutionEventsChannel(config),
          runner,
          logger,
          ownerInstanceId,
        );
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
        WarehouseLifecycleLock,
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
        warehouseLock: WarehouseLifecycleLock,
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
            cargoHandlingTicks: config.get('SIMULATION_CARGO_HANDLING_TICKS', {
              infer: true,
            }),
            maxSearchTicks: config.get('SIMULATION_MAX_SEARCH_TICKS', {
              infer: true,
            }),
          },
          warehouseLock,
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
        SimulationExecutionEventsPublisher,
      ],

      useFactory: (
        warehouseAccess: WarehouseAccess,
        store: SimulationStateStore,
        lock: SimulationLockService,
        runner: SimulationRunnerPort,
        logger: NestjsLogger,
        publisher: SimulationExecutionEventsPublisher,
      ): PauseSimulation => {
        return new PauseSimulation(warehouseAccess, store, lock, runner, logger, publisher);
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
        SimulationExecutionEventsPublisher,
      ],

      useFactory: (
        warehouseAccess: WarehouseAccess,
        store: SimulationStateStore,
        lock: SimulationLockService,
        runner: SimulationRunnerPort,
        logger: NestjsLogger,
        publisher: SimulationExecutionEventsPublisher,
      ): StopSimulation => {
        return new StopSimulation(warehouseAccess, store, lock, runner, logger, publisher);
      },
    },
  ],

  exports: [SimulationStateModule],
})
export class SimulationRuntimeModule {}
