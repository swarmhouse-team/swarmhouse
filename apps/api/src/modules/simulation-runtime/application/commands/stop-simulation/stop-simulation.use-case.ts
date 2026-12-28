import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';

import type { SimulationRun } from '../../../domain/simulation-run';

import { SimulationStateConflictError, SimulationStateCorruptError } from '../../errors';

import type {
  SimulationExecution,
  SimulationExecutionEventsPublisher,
  SimulationRunnerPort,
  SimulationStateStore,
} from '../../ports';

import { executeStoreOperation, type SimulationLockService } from '../../services';

import type { StopSimulationInput, StopSimulationResult } from './stop-simulation.types';

export class StopSimulation {
  constructor(
    private readonly warehouseAccess: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly store: SimulationStateStore,
    private readonly lock: SimulationLockService,
    private readonly runner: SimulationRunnerPort,
    private readonly logger: LoggerPort,
    private readonly publisher: SimulationExecutionEventsPublisher,
  ) {}

  async execute(input: StopSimulationInput): Promise<StopSimulationResult> {
    const { warehouseId, actorUserId } = input;

    await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

    const stoppedExecution = await this.lock.withLock<SimulationExecution | null>(
      warehouseId,
      async (token) => {
        let current: SimulationRun | null;

        try {
          current = await executeStoreOperation(this.logger, warehouseId, 'stop', 'read', () =>
            this.store.get(warehouseId),
          );
        } catch (error) {
          if (!(error instanceof SimulationStateCorruptError)) {
            throw error;
          }

          const result = await executeStoreOperation(
            this.logger,
            warehouseId,
            'stop',
            'write',
            () => this.store.resetCorruptState(warehouseId, token),
          );

          if (result !== 'applied') {
            throw new SimulationStateConflictError(warehouseId, result);
          }

          this.logger.warn('simulation.stop.corrupt_state_reset', {
            warehouseId,
            reason: error.message,
          });

          return null;
        }

        if (!current) {
          return null;
        }

        const result = await executeStoreOperation(this.logger, warehouseId, 'stop', 'write', () =>
          this.store.compareAndSet(warehouseId, token, current, null),
        );

        if (result !== 'applied') {
          throw new SimulationStateConflictError(warehouseId, result);
        }

        if (current.status !== 'running') {
          return null;
        }

        const execution: SimulationExecution = {
          warehouseId: current.warehouseId,
          id: current.id,
          executionId: current.executionId,
          ownerInstanceId: current.ownerInstanceId,
        };

        try {
          this.runner.stop(execution);
        } catch {
          this.logger.warn('simulation.stop.runner_stop_failed', {
            warehouseId,
            runId: execution.id,
            executionId: execution.executionId,
            ownerInstanceId: execution.ownerInstanceId,
          });
        }

        return execution;
      },
    );

    if (stoppedExecution !== null) {
      await this.publishStopped(stoppedExecution);
    }

    return this.toResult(warehouseId);
  }

  private async publishStopped(execution: SimulationExecution): Promise<void> {
    try {
      await this.publisher.publishStopped(execution);
    } catch {
      this.logger.warn('simulation.stop.publish_stopped_failed', {
        warehouseId: execution.warehouseId,
        runId: execution.id,
        executionId: execution.executionId,
        ownerInstanceId: execution.ownerInstanceId,
      });
    }
  }

  private toResult(warehouseId: string): StopSimulationResult {
    return {
      warehouseId,
      status: 'idle',
    };
  }
}
