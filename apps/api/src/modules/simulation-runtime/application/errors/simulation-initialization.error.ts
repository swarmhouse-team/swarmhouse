export class SimulationInitializationError extends Error {
  constructor(public readonly warehouseId: string) {
    super('Simulation initialization failed');

    this.name = 'SimulationInitializationError';
  }
}
