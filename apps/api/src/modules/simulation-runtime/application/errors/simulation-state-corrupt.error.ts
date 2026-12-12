export class SimulationStateCorruptError extends Error {
  constructor(message = 'Simulation state is corrupt') {
    super(message);

    this.name = 'SimulationStateCorruptError';
  }
}
