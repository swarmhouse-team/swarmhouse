import { step, type StepResult } from '@robots/simulation';

import type { IdGenerator } from '../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../common/application/logger.port';
import { SimulationStateCorruptError } from '../../application/errors/simulation-state-corrupt.error';
import type {
  SimulationExecution,
  SimulationRunnerPort,
} from '../../application/ports/simulation-runner.port';
import type { SimulationStateStore } from '../../application/ports/simulation-state.store';

import type {
  ErrorSimulationRun,
  InterruptedSimulationRun,
  RunningSimulationRun,
} from '../../domain/simulation-run';

const LOCK_RETRY_DELAY_MS = 100;
const STORE_RETRY_DELAY_MS = 1_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;

type LocalExecution = {
  identity: SimulationExecution;
  timer: ReturnType<typeof setTimeout> | undefined;
};

type TickOutcome = 'next' | 'retry-lock' | 'retry-store' | 'stop';

export class SimulationRunner implements SimulationRunnerPort {
  private readonly executions = new Map<string, LocalExecution>();

  private destroyed = false;

  constructor(
    private readonly store: SimulationStateStore,
    private readonly ids: IdGenerator,
    private readonly logger: LoggerPort,
    private readonly ownerInstanceId: string,
    private readonly tickIntervalMs: number,
  ) {
    if (
      !Number.isSafeInteger(tickIntervalMs) ||
      tickIntervalMs <= 0 ||
      tickIntervalMs > MAX_TIMER_DELAY_MS
    ) {
      throw new Error('Invalid simulation tick interval');
    }
  }

  start(execution: SimulationExecution): void {
    if (this.destroyed) {
      throw new Error('Simulation runner is destroyed');
    }

    if (execution.ownerInstanceId !== this.ownerInstanceId) {
      throw new Error('Simulation execution belongs to another instance');
    }

    const existing = this.executions.get(execution.warehouseId);

    if (existing) {
      if (this.matchesExecution(existing.identity, execution)) {
        return;
      }

      this.cancelExecution(existing);
    }

    const local: LocalExecution = {
      identity: {
        warehouseId: execution.warehouseId,
        id: execution.id,
        executionId: execution.executionId,
        ownerInstanceId: execution.ownerInstanceId,
      },
      timer: undefined,
    };

    this.executions.set(execution.warehouseId, local);

    this.scheduleNextTick(local, this.tickIntervalMs);
  }

  stop(execution: SimulationExecution): void {
    const local = this.executions.get(execution.warehouseId);

    if (!local || !this.matchesExecution(local.identity, execution)) {
      return;
    }

    this.cancelExecution(local);
  }

  isRunning(execution: SimulationExecution): boolean {
    const local = this.executions.get(execution.warehouseId);

    return (
      local !== undefined &&
      this.isCurrentExecution(local) &&
      this.matchesExecution(local.identity, execution)
    );
  }

  onModuleDestroy(): void {
    this.destroyed = true;

    for (const local of this.executions.values()) {
      this.cancelExecution(local);
    }
  }

  private matchesExecution(first: SimulationExecution, second: SimulationExecution): boolean {
    return (
      first.warehouseId === second.warehouseId &&
      first.id === second.id &&
      first.executionId === second.executionId &&
      first.ownerInstanceId === second.ownerInstanceId
    );
  }

  private isCurrentExecution(local: LocalExecution): boolean {
    return !this.destroyed && this.executions.get(local.identity.warehouseId) === local;
  }

  private cancelExecution(local: LocalExecution): void {
    if (local.timer !== undefined) {
      clearTimeout(local.timer);
      local.timer = undefined;
    }

    if (this.executions.get(local.identity.warehouseId) === local) {
      this.executions.delete(local.identity.warehouseId);
    }
  }

  private scheduleNextTick(local: LocalExecution, delayMs: number): void {
    if (!this.isCurrentExecution(local)) {
      return;
    }

    local.timer = setTimeout(() => {
      local.timer = undefined;

      void this.executeTick(local);
    }, delayMs);
  }

  private async executeTick(local: LocalExecution): Promise<void> {
    if (!this.isCurrentExecution(local)) {
      return;
    }

    const startedAt = performance.now();

    try {
      const token = this.ids.next();

      const outcome = await this.executeLockedTick(local, token);

      if (!this.isCurrentExecution(local)) {
        return;
      }

      switch (outcome) {
        case 'stop':
          this.cancelExecution(local);
          return;

        case 'retry-lock':
          this.scheduleNextTick(local, LOCK_RETRY_DELAY_MS);
          return;

        case 'retry-store':
          this.scheduleNextTick(local, STORE_RETRY_DELAY_MS);
          return;

        case 'next': {
          const elapsedMs = performance.now() - startedAt;

          const delayMs = Math.max(0, this.tickIntervalMs - elapsedMs);

          this.scheduleNextTick(local, delayMs);
          return;
        }
      }
    } catch {
      this.logger.error('simulation.runner.unexpected_error', {
        ...local.identity,
      });

      this.cancelExecution(local);
    }
  }

  private async executeLockedTick(local: LocalExecution, token: string): Promise<TickOutcome> {
    const { warehouseId } = local.identity;

    let acquired = false;
    let operation = 'acquire';

    try {
      acquired = await this.store.tryAcquire(warehouseId, token);

      if (!acquired) {
        return 'retry-lock';
      }

      if (!this.isCurrentExecution(local)) {
        return 'stop';
      }

      operation = 'read';

      const current = await this.store.get(warehouseId);

      if (
        !this.isCurrentExecution(local) ||
        current === null ||
        current.status !== 'running' ||
        !this.matchesExecution(local.identity, current)
      ) {
        return 'stop';
      }

      operation = 'heartbeat';

      const heartbeatActive = await this.store.hasActiveHeartbeat(warehouseId, current);

      if (!this.isCurrentExecution(local)) {
        return 'stop';
      }

      const next: RunningSimulationRun | ErrorSimulationRun | InterruptedSimulationRun =
        heartbeatActive
          ? this.calculateNextRun(current)
          : {
              id: current.id,
              warehouseId: current.warehouseId,
              status: 'interrupted',
              state: current.state,
            };

      if (!this.isCurrentExecution(local)) {
        return 'stop';
      }

      operation = 'write';

      const result = await this.store.compareAndSet(warehouseId, token, current, next);

      if (result === 'conflict') {
        if (next.status === 'interrupted' || !this.isCurrentExecution(local)) {
          return 'stop';
        }

        operation = 'heartbeat';

        const heartbeatStillActive = await this.store.hasActiveHeartbeat(warehouseId, current);

        if (!this.isCurrentExecution(local) || heartbeatStillActive) {
          return 'stop';
        }

        // The rejected tick must never be replayed. Reacquire the lock and
        // re-read the run before attempting an interruption.
        return 'retry-lock';
      }

      if (result === 'lock-lost') {
        this.logger.warn('simulation.runner.lock_lost', {
          ...local.identity,
        });

        return 'retry-lock';
      }

      if (next.status === 'interrupted') {
        this.logger.warn('simulation.runner.interrupted', {
          ...local.identity,
        });

        return 'stop';
      }

      if (next.status === 'error') {
        this.logger.error('simulation.runner.engine_error', {
          ...local.identity,
          code: next.error.code,
          tick: next.error.tick,
        });

        return 'stop';
      }

      return 'next';
    } catch (error: unknown) {
      if (error instanceof SimulationStateCorruptError) {
        this.logger.error('simulation.runner.state_corrupt', {
          ...local.identity,
        });

        return 'stop';
      }

      this.logger.warn('simulation.runner.store_failure', {
        ...local.identity,
        operation,
      });

      return 'retry-store';
    } finally {
      if (acquired) {
        try {
          const released = await this.store.release(warehouseId, token);

          if (!released) {
            this.logger.warn('simulation.runner.lock_not_released', {
              ...local.identity,
            });
          }
        } catch {
          this.logger.warn('simulation.runner.lock_release_failed', {
            ...local.identity,
          });
        }
      }
    }
  }

  private calculateNextRun(
    current: RunningSimulationRun,
  ): RunningSimulationRun | ErrorSimulationRun {
    let result: StepResult;

    try {
      result = step(current.state);
    } catch {
      return this.createErrorRun(current, 'ENGINE_EXCEPTION', 'Unexpected simulation engine error');
    }

    if (result.success) {
      return {
        ...current,
        state: result.state,
      };
    }

    if (result.source === 'CORE') {
      return this.createErrorRun(
        current,
        result.error.code,
        `Simulation step failed: ${result.error.code}`,
      );
    }

    return this.createErrorRun(current, 'ORCHESTRATOR_ERROR', 'Simulation orchestration failed');
  }

  private createErrorRun(
    current: RunningSimulationRun,
    code: string,
    message: string,
  ): ErrorSimulationRun {
    return {
      id: current.id,
      warehouseId: current.warehouseId,
      status: 'error',
      state: current.state,
      error: {
        code,
        message,
        tick: current.state.tick + 1,
      },
    };
  }
}
