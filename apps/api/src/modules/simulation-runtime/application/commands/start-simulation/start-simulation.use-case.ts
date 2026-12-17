import { createSimulation, type SimulationConfig } from '@robots/simulation';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';
import type { GetWarehouseMap } from '../../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';

import type { RunningSimulationRun } from '../../../domain/simulation-run';

import {
  SimulationInitializationError,
  SimulationInvalidTransitionError,
  SimulationRunnerStartError,
  SimulationStateConflictError,
  SimulationStoreUnavailableError,
} from '../../errors';

import { toSimulationInitConfig } from '../../mapping/warehouse-map.mapper';

import type { SimulationRunnerPort, SimulationStateStore } from '../../ports';

import {
  executeStoreOperation,
  resolveSimulationRunHeartbeat,
  type SimulationLockService,
} from '../../services';

import type { StartSimulationInput, StartSimulationResult } from './start-simulation.types';

type StartAttempt =
  | {
      kind: 'started';
      run: RunningSimulationRun;
    }
  | {
      kind: 'uncertain';
      run: RunningSimulationRun;
      error: SimulationStoreUnavailableError;
    };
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

    const attempt = await this.lock.withLock<StartAttempt>(warehouseId, async (token) => {
      const stored = await executeStoreOperation(this.logger, warehouseId, 'start', 'read', () =>
        this.store.get(warehouseId),
      );

      const current = await resolveSimulationRunHeartbeat(
        this.store,
        this.logger,
        warehouseId,
        token,
        'start',
        stored,
      );

      if (current?.status === 'running') {
        return { kind: 'started', run: current };
      }

      if (current && current.status !== 'paused') {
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

      try {
        const result = await executeStoreOperation(this.logger, warehouseId, 'start', 'write', () =>
          this.store.compareAndSet(warehouseId, token, current, next),
        );

        if (result !== 'applied') {
          throw new SimulationStateConflictError(warehouseId, result);
        }
      } catch (error: unknown) {
        if (error instanceof SimulationStoreUnavailableError) {
          return {
            kind: 'uncertain',
            run: next,
            error,
          };
        }

        throw error;
      }

      this.startRunner(next);

      return { kind: 'started', run: next };
    });

    if (attempt.kind === 'started') {
      return this.toResult(attempt.run);
    }

    return this.recoverStart(attempt.run, attempt.error);
  }
  private async recoverStart(
    attempted: RunningSimulationRun,
    originalError: SimulationStoreUnavailableError,
  ): Promise<StartSimulationResult> {
    const { warehouseId } = attempted;

    return this.lock.withLock(warehouseId, async (token) => {
      const current = await executeStoreOperation(this.logger, warehouseId, 'start', 'read', () =>
        this.store.get(warehouseId),
      );

      if (
        current?.status !== 'running' ||
        current.warehouseId !== attempted.warehouseId ||
        current.id !== attempted.id ||
        current.executionId !== attempted.executionId ||
        current.ownerInstanceId !== attempted.ownerInstanceId
      ) {
        throw originalError;
      }
      const resolved = await resolveSimulationRunHeartbeat(
        this.store,
        this.logger,
        warehouseId,
        token,
        'start',
        current,
      );

      if (resolved?.status !== 'running') {
        throw new SimulationInvalidTransitionError(
          warehouseId,
          'start',
          resolved?.status ?? 'idle',
        );
      }

      const result = await executeStoreOperation(this.logger, warehouseId, 'start', 'write', () =>
        this.store.compareAndSet(warehouseId, token, current, current),
      );

      if (result !== 'applied') {
        throw new SimulationStateConflictError(warehouseId, result);
      }

      this.startRunner(current);

      this.logger.info('simulation.start.recovered', {
        warehouseId,
        runId: current.id,
        executionId: current.executionId,
        ownerInstanceId: current.ownerInstanceId,
      });

      return this.toResult(current);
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
  private startRunner(run: RunningSimulationRun): void {
    try {
      this.runner.start({
        warehouseId: run.warehouseId,
        id: run.id,
        executionId: run.executionId,
        ownerInstanceId: run.ownerInstanceId,
      });
    } catch {
      this.logger.error('simulation.start.runner_failed', {
        warehouseId: run.warehouseId,
        runId: run.id,
        executionId: run.executionId,
        ownerInstanceId: run.ownerInstanceId,
      });

      throw new SimulationRunnerStartError(run.warehouseId);
    }
  }
}
