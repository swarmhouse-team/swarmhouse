export class SimulationBusyError extends Error {
  constructor(public readonly warehouseId: string) {
    super('Simulation is busy');

    this.name = 'SimulationBusyError';
  }
}
