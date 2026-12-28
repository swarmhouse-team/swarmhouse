import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';

import type { PausedSimulationRun } from '../../../domain/simulation-run';

import { SimulationInvalidTransitionError, SimulationStateConflictError } from '../../errors';

import type {
  SimulationExecution,
  SimulationExecutionEventsPublisher,
  SimulationRunnerPort,
  SimulationStateStore,
} from '../../ports';

import {
  executeStoreOperation,
  resolveSimulationRunHeartbeat,
  type SimulationLockService,
} from '../../services';

import type { PauseSimulationInput, PauseSimulationResult } from './pause-simulation.types';

type PauseOutcome = Readonly<{
  result: PauseSimulationResult;
  stoppedExecution: SimulationExecution | null;
}>;

export class PauseSimulation {
  constructor(
    private readonly warehouseAccess: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly store: SimulationStateStore,
    private readonly lock: SimulationLockService,
    private readonly runner: SimulationRunnerPort,
    private readonly logger: LoggerPort,
    private readonly publisher: SimulationExecutionEventsPublisher,
  ) {}

  async execute(input: PauseSimulationInput): Promise<PauseSimulationResult> {
    const { warehouseId, actorUserId } = input;

    await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

    const outcome = await this.lock.withLock<PauseOutcome>(warehouseId, async (token) => {
      const stored = await executeStoreOperation(this.logger, warehouseId, 'pause', 'read', () =>
        this.store.get(warehouseId),
      );

      const current = await resolveSimulationRunHeartbeat(
        this.store,
        this.logger,
        warehouseId,
        token,
        'pause',
        stored,
      );

      if (!current) {
        throw new SimulationInvalidTransitionError(warehouseId, 'pause', 'idle');
      }

      if (current.status === 'paused') {
        return {
          result: this.toResult(current),
          stoppedExecution: null,
        };
      }

      if (current.status !== 'running') {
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

      if (result === 'conflict') {
        const resolved = await resolveSimulationRunHeartbeat(
          this.store,
          this.logger,
          warehouseId,
          token,
          'pause',
          current,
        );

        if (resolved?.status === 'interrupted') {
          throw new SimulationInvalidTransitionError(warehouseId, 'pause', 'interrupted');
        }
      }

      if (result !== 'applied') {
        throw new SimulationStateConflictError(warehouseId, result);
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
        this.logger.warn('simulation.pause.runner_stop_failed', {
          warehouseId,
          runId: execution.id,
          executionId: execution.executionId,
          ownerInstanceId: execution.ownerInstanceId,
        });
      }

      return {
        result: this.toResult(next),
        stoppedExecution: execution,
      };
    });

    if (outcome.stoppedExecution !== null) {
      await this.publishStopped(outcome.stoppedExecution);
    }

    return outcome.result;
  }

  private async publishStopped(execution: SimulationExecution): Promise<void> {
    try {
      await this.publisher.publishStopped(execution);
    } catch {
      this.logger.warn('simulation.pause.publish_stopped_failed', {
        warehouseId: execution.warehouseId,
        runId: execution.id,
        executionId: execution.executionId,
        ownerInstanceId: execution.ownerInstanceId,
      });
    }
  }

  private toResult(run: PausedSimulationRun): PauseSimulationResult {
    return {
      warehouseId: run.warehouseId,
      runId: run.id,
      status: 'paused',
    };
  }
}
