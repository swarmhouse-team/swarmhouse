import { createSimulation, type SimulationConfig } from '@robots/simulation';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';
import type { GetWarehouseMap } from '../../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';

import type { RunningSimulationRun } from '../../../domain/simulation-run';

import { SimulationInitializationError } from '../../errors/simulation-initialization.error';
import { SimulationInvalidTransitionError } from '../../errors/simulation-invalid-transition.error';
import { SimulationRunnerStartError } from '../../errors/simulation-runner-start.error';
import { SimulationStateConflictError } from '../../errors/simulation-state-conflict.error';
import { executeStoreOperation } from '../../services/execute-store-operation';

import { toSimulationInitConfig } from '../../mapping/warehouse-map.mapper';

import type { SimulationRunnerPort } from '../../ports/simulation-runner.port';
import type { SimulationStateStore } from '../../ports/simulation-state.store';

import type { SimulationLockService } from '../../services/simulation-lock.service';

import type { StartSimulationInput, StartSimulationResult } from './start-simulation.types';

export class StartSimulation {
  constructor(
    private readonly warehouseAccess: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly getWarehouseMap: Pick<GetWarehouseMap, 'execute'>,
    private readonly store: SimulationStateStore,
    private readonly lock: SimulationLockService,
    private readonly runner: SimulationRunnerPort,
    private readonly ids: IdGenerator,
    private readonly logger: LoggerPort,
    private readonly ownerInstanceId: string,
    private readonly config: SimulationConfig,
  ) {}

  async execute(input: StartSimulationInput): Promise<StartSimulationResult> {
    const { warehouseId, actorUserId } = input;

    await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

    return this.lock.withLock(warehouseId, async (token) => {
      const current = await executeStoreOperation(this.logger, warehouseId, 'start', 'read', () =>
        this.store.get(warehouseId),
      );

      if (current?.status === 'running') {
        return this.toResult(current);
      }

      if (current?.status === 'error') {
        throw new SimulationInvalidTransitionError(warehouseId, 'start', current.status);
      }

      const next: RunningSimulationRun =
        current?.status === 'paused'
          ? {
              id: current.id,
              warehouseId: current.warehouseId,
              status: 'running',
              state: current.state,
              executionId: this.ids.next(),
              ownerInstanceId: this.ownerInstanceId,
            }
          : await this.createNewRun(input);

      const result = await executeStoreOperation(this.logger, warehouseId, 'start', 'write', () =>
        this.store.compareAndSet(warehouseId, token, current, next),
      );

      if (result !== 'applied') {
        throw new SimulationStateConflictError(warehouseId, result);
      }

      try {
        this.runner.start({
          warehouseId: next.warehouseId,
          id: next.id,
          executionId: next.executionId,
          ownerInstanceId: next.ownerInstanceId,
        });
      } catch {
        this.logger.error('simulation.start.runner_failed', {
          warehouseId,
          runId: next.id,
          executionId: next.executionId,
          ownerInstanceId: next.ownerInstanceId,
        });

        throw new SimulationRunnerStartError(warehouseId);
      }

      return this.toResult(next);
    });
  }

  private async createNewRun(input: StartSimulationInput): Promise<RunningSimulationRun> {
    const { warehouseId, actorUserId } = input;

    const { snapshot } = await this.getWarehouseMap.execute({
      warehouseId,
      actorUserId,
    });

    const initConfig = toSimulationInitConfig(snapshot, this.config);

    const result = createSimulation(initConfig);

    if (!result.success) {
      this.logger.warn('simulation.start.initialization_failed', {
        warehouseId,
        codes: result.errors.map((error) => error.code).join(','),
      });

      throw new SimulationInitializationError(warehouseId);
    }

    return {
      id: this.ids.next(),
      warehouseId,
      status: 'running',
      state: result.state,
      executionId: this.ids.next(),
      ownerInstanceId: this.ownerInstanceId,
    };
  }

  private toResult(run: RunningSimulationRun): StartSimulationResult {
    return {
      warehouseId: run.warehouseId,
      runId: run.id,
      status: 'running',
    };
  }
}
