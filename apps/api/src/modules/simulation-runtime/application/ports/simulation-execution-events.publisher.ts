import type { SimulationExecution } from './simulation-runner.port';

export abstract class SimulationExecutionEventsPublisher {
  abstract publishStopped(execution: SimulationExecution): Promise<void>;
}
