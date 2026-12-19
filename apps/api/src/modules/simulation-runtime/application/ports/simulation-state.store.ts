import type {
  ErrorSimulationRun,
  InterruptedSimulationRun,
  PausedSimulationRun,
  RunningSimulationRun,
  SimulationRun,
} from '../../domain/simulation-run';

export type SimulationRunIdentity =
  | Pick<RunningSimulationRun, 'id' | 'status' | 'executionId' | 'ownerInstanceId'>
  | Pick<PausedSimulationRun, 'id' | 'status'>
  | Pick<ErrorSimulationRun, 'id' | 'status'>
  | Pick<InterruptedSimulationRun, 'id' | 'status'>;

export type SimulationStateWriteResult = 'applied' | 'conflict' | 'lock-lost';

export abstract class SimulationStateStore {
  abstract get(warehouseId: string): Promise<SimulationRun | null>;

  abstract hasActiveHeartbeat(
    warehouseId: string,
    execution: Extract<SimulationRunIdentity, { status: 'running' }>,
  ): Promise<boolean>;

  abstract tryAcquire(warehouseId: string, token: string): Promise<boolean>;

  abstract release(warehouseId: string, token: string): Promise<boolean>;

  abstract compareAndSet(
    warehouseId: string,
    lockToken: string,
    expected: SimulationRunIdentity | null,
    next: SimulationRun | null,
  ): Promise<SimulationStateWriteResult>;

  abstract resetCorruptState(
    warehouseId: string,
    lockToken: string,
  ): Promise<SimulationStateWriteResult>;
}
