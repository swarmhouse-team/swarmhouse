import type { RunningSimulationRun } from '../../domain/simulation-run';

export type SimulationExecution = Readonly<
  Pick<RunningSimulationRun, 'warehouseId' | 'id' | 'executionId' | 'ownerInstanceId'>
>;

export abstract class SimulationRunnerPort {
  abstract start(execution: SimulationExecution): void;
  abstract stop(execution: SimulationExecution): void;
  abstract isRunning(execution: SimulationExecution): boolean;
}
