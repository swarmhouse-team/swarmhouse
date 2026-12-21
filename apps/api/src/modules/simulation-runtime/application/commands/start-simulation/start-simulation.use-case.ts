import { createSimulation, type SimulationConfig } from '@robots/simulation';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { WarehouseAccess } from '../../../../warehouse/application/warehouse-access';
import type { WarehouseLifecycleLock } from '../../../../warehouse/application/ports/system/warehouse-lifecycle-lock';
import type { GetWarehouseMap } from '../../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.use-case';

import type {
  ErrorSimulationRun,
  PausedSimulationRun,
  RunningSimulationRun,
} from '../../../domain/simulation-run';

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
      previous: PausedSimulationRun | null;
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
    private readonly warehouseLock: WarehouseLifecycleLock,
  ) {}

  async execute(input: StartSimulationInput): Promise<StartSimulationResult> {
    const { warehouseId, actorUserId } = input;

    await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

    const attempt = await this.lock.withLock<StartAttempt>(warehouseId, (token) =>
      this.warehouseLock.withLock<StartAttempt>(warehouseId, async () => {
        await this.warehouseAccess.requireOwner(warehouseId, actorUserId);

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
          await this.ensureRunner(current, token);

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
          const result = await executeStoreOperation(
            this.logger,
            warehouseId,
            'start',
            'write',
            () => this.store.compareAndSet(warehouseId, token, current, next),
          );

          if (result !== 'applied') {
            throw new SimulationStateConflictError(warehouseId, result);
          }
        } catch (error: unknown) {
          if (error instanceof SimulationStoreUnavailableError) {
            return {
              kind: 'uncertain',
              run: next,
              previous: current,
              error,
            };
          }

          throw error;
        }

        await this.startRunner(next, token, current);

        return { kind: 'started', run: next };
      }),
    );

    if (attempt.kind === 'started') {
      return this.toResult(attempt.run);
    }

    return this.recoverStart(attempt.run, attempt.previous, attempt.error);
  }

  private async compensateRunnerStart(
    run: RunningSimulationRun,
    token: string,
    previous: PausedSimulationRun | null | undefined,
  ): Promise<void> {
    const { warehouseId } = run;

    const execution = {
      warehouseId,
      id: run.id,
      executionId: run.executionId,
      ownerInstanceId: run.ownerInstanceId,
    };

    try {
      this.runner.stop(execution);
    } catch {
      this.logger.error('simulation.start.runner_cleanup_failed', {
        warehouseId,
        runId: run.id,
        executionId: run.executionId,
        ownerInstanceId: run.ownerInstanceId,
      });
    }

    const fallback: ErrorSimulationRun = {
      id: run.id,
      warehouseId,
      status: 'error',
      state: run.state,
      error: {
        code: 'RUNNER_START_FAILED',
        message: 'Failed to start simulation runner',
        tick: run.state.tick + 1,
      },
    };

    const next = previous === undefined ? fallback : previous;

    try {
      const result = await executeStoreOperation(this.logger, warehouseId, 'start', 'write', () =>
        this.store.compareAndSet(warehouseId, token, run, next),
      );

      if (result !== 'applied') {
        throw new SimulationStateConflictError(warehouseId, result);
      }
    } catch {
      this.logger.error('simulation.start.compensation_failed', {
        warehouseId,
        runId: run.id,
        executionId: run.executionId,
        ownerInstanceId: run.ownerInstanceId,
      });

      return;
    }

    this.logger.info('simulation.start.compensated', {
      warehouseId,
      runId: run.id,
      executionId: run.executionId,
      ownerInstanceId: run.ownerInstanceId,
      status: next?.status ?? 'idle',
    });
  }

  private async ensureRunner(
    run: RunningSimulationRun,
    token: string,
    previous?: PausedSimulationRun | null,
  ): Promise<void> {
    if (run.ownerInstanceId !== this.ownerInstanceId) {
      return;
    }

    const execution = {
      warehouseId: run.warehouseId,
      id: run.id,
      executionId: run.executionId,
      ownerInstanceId: run.ownerInstanceId,
    };

    if (this.runner.isRunning(execution)) {
      return;
    }

    const result = await executeStoreOperation(this.logger, run.warehouseId, 'start', 'write', () =>
      this.store.compareAndSet(run.warehouseId, token, run, run),
    );

    if (result !== 'applied') {
      throw new SimulationStateConflictError(run.warehouseId, result);
    }

    await this.startRunner(run, token, previous);

    this.logger.info('simulation.start.recovered', {
      warehouseId: run.warehouseId,
      runId: run.id,
      executionId: run.executionId,
      ownerInstanceId: run.ownerInstanceId,
    });
  }

  private async recoverStart(
    attempted: RunningSimulationRun,
    previous: PausedSimulationRun | null,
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
      const rollbackState = resolved.state.tick === attempted.state.tick ? previous : undefined;

      await this.ensureRunner(resolved, token, rollbackState);

      return this.toResult(resolved);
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
  private async startRunner(
    run: RunningSimulationRun,
    token: string,
    previous: PausedSimulationRun | null | undefined,
  ): Promise<void> {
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

      await this.compensateRunnerStart(run, token, previous);

      throw new SimulationRunnerStartError(run.warehouseId);
    }
  }
}
