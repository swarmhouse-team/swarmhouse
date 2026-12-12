export class SimulationRunnerStartError extends Error {
  constructor(public readonly warehouseId: string) {
    super('Simulation runner failed to start');

    this.name = 'SimulationRunnerStartError';
  }
}
