export class SimulationStoreUnavailableError extends Error {
  constructor(
    message = 'Simulation state store is unavailable',
    readonly originalError?: unknown,
  ) {
    super(message);

    this.name = 'SimulationStoreUnavailableError';
  }
}
