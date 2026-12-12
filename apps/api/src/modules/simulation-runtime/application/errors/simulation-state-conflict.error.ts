export class SimulationStateConflictError extends Error {
  constructor(
    public readonly warehouseId: string,
    public readonly reason: 'conflict' | 'lock-lost',
  ) {
    super(`Simulation state update failed: ${reason}`);

    this.name = 'SimulationStateConflictError';
  }
}
