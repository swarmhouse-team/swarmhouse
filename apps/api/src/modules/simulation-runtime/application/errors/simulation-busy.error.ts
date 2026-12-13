import { SimulationApplicationError } from './simulation-application.error';

export class SimulationBusyError extends SimulationApplicationError {
  constructor(public readonly warehouseId: string) {
    super('SIMULATION_BUSY', 'Simulation is busy', { warehouseId }, undefined, {
      clientStatus: 409,
    });
  }
}
