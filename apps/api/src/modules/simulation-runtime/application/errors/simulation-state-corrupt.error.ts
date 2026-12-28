import { SimulationApplicationError } from './simulation-application.error';

export class SimulationStateCorruptError extends SimulationApplicationError {
  constructor(message = 'Simulation state is corrupt') {
    super('SIMULATION_STATE_CORRUPT', message);
  }
}
