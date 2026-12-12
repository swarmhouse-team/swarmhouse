import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';

import { SimulationStateConflictError } from '../../errors/simulation-state-conflict.error';

import type { SimulationRunnerPort } from '../../ports/simulation-runner.port';
import type { SimulationStateStore } from '../../ports/simulation-state.store';

import { executeStoreOperation } from '../../services/execute-store-operation';
import type { SimulationLockService } from '../../services/simulation-lock.service';

import type { StopSimulationInput, StopSimulationResult } from './stop-simulation.types';

export class StopSimulation {
  constructor(
    private readonly warehouseAccess: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly store: SimulationStateStore,
    private readonly lock: SimulationLockService,
    private readonly runner: SimulationRunnerPort,
    private readonly logger: LoggerPort,
  ) {}

  async execute(input: StopSimulationInput): Promise<StopSimulationResult> {
    const { warehouseId, actorUserId } = input;

    await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

    return this.lock.withLock(warehouseId, async (token) => {
      const current = await executeStoreOperation(this.logger, warehouseId, 'stop', 'read', () =>
        this.store.get(warehouseId),
      );

      if (!current) {
        return this.toResult(warehouseId);
      }

      const result = await executeStoreOperation(this.logger, warehouseId, 'stop', 'write', () =>
        this.store.compareAndSet(warehouseId, token, current, null),
      );

      if (result !== 'applied') {
        throw new SimulationStateConflictError(warehouseId, result);
      }

      if (current.status === 'running') {
        try {
          this.runner.stop({
            warehouseId: current.warehouseId,
            id: current.id,
            executionId: current.executionId,
            ownerInstanceId: current.ownerInstanceId,
          });
        } catch {
          this.logger.warn('simulation.stop.runner_stop_failed', {
            warehouseId,
            runId: current.id,
            executionId: current.executionId,
            ownerInstanceId: current.ownerInstanceId,
          });
        }
      }

      return this.toResult(warehouseId);
    });
  }

  private toResult(warehouseId: string): StopSimulationResult {
    return {
      warehouseId,
      status: 'idle',
    };
  }
}
