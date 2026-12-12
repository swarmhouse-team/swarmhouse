import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';

import type { PausedSimulationRun } from '../../../domain/simulation-run';

import { SimulationInvalidTransitionError } from '../../errors/simulation-invalid-transition.error';
import { SimulationStateConflictError } from '../../errors/simulation-state-conflict.error';

import type { SimulationRunnerPort } from '../../ports/simulation-runner.port';
import type { SimulationStateStore } from '../../ports/simulation-state.store';

import { executeStoreOperation } from '../../services/execute-store-operation';
import type { SimulationLockService } from '../../services/simulation-lock.service';

import type { PauseSimulationInput, PauseSimulationResult } from './pause-simulation.types';

export class PauseSimulation {
  constructor(
    private readonly warehouseAccess: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly store: SimulationStateStore,
    private readonly lock: SimulationLockService,
    private readonly runner: SimulationRunnerPort,
    private readonly logger: LoggerPort,
  ) {}

  async execute(input: PauseSimulationInput): Promise<PauseSimulationResult> {
    const { warehouseId, actorUserId } = input;

    await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

    return this.lock.withLock(warehouseId, async (token) => {
      const current = await executeStoreOperation(this.logger, warehouseId, 'pause', 'read', () =>
        this.store.get(warehouseId),
      );

      if (!current) {
        throw new SimulationInvalidTransitionError(warehouseId, 'pause', 'idle');
      }

      if (current.status === 'paused') {
        return this.toResult(current);
      }

      if (current.status === 'error') {
        throw new SimulationInvalidTransitionError(warehouseId, 'pause', current.status);
      }

      const next: PausedSimulationRun = {
        id: current.id,
        warehouseId: current.warehouseId,
        status: 'paused',
        state: current.state,
      };

      const result = await executeStoreOperation(this.logger, warehouseId, 'pause', 'write', () =>
        this.store.compareAndSet(warehouseId, token, current, next),
      );

      if (result !== 'applied') {
        throw new SimulationStateConflictError(warehouseId, result);
      }

      try {
        this.runner.stop({
          warehouseId: current.warehouseId,
          id: current.id,
          executionId: current.executionId,
          ownerInstanceId: current.ownerInstanceId,
        });
      } catch {
        this.logger.warn('simulation.pause.runner_stop_failed', {
          warehouseId,
          runId: current.id,
          executionId: current.executionId,
          ownerInstanceId: current.ownerInstanceId,
        });
      }

      return this.toResult(next);
    });
  }

  private toResult(run: PausedSimulationRun): PauseSimulationResult {
    return {
      warehouseId: run.warehouseId,
      runId: run.id,
      status: 'paused',
    };
  }
}
