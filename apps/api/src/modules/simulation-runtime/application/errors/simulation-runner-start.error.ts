import { SimulationApplicationError } from './simulation-application.error';

export class SimulationRunnerStartError extends SimulationApplicationError {
  constructor(public readonly warehouseId: string) {
    super(
      'SIMULATION_RUNNER_START_FAILED',
      'Simulation runner failed to start',
      { warehouseId },
      undefined,
      {
        logFields: { warehouseId },
      },
    );
  }
}
