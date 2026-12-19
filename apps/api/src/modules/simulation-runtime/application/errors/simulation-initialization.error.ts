import { SimulationApplicationError } from './simulation-application.error';

export class SimulationInitializationError extends SimulationApplicationError {
  constructor(public readonly warehouseId: string) {
    super(
      'SIMULATION_INITIALIZATION_FAILED',
      'Simulation initialization failed',
      { warehouseId },
      undefined,
      { clientStatus: 422 },
    );
  }
}
