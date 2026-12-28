import { SimulationApplicationError } from './simulation-application.error';

export class SimulationStoreUnavailableError extends SimulationApplicationError {
  constructor(
    message = 'Simulation state store is unavailable',
    readonly originalError?: unknown,
  ) {
    super('SERVICE_UNAVAILABLE', message, undefined, originalError, {
      clientStatus: 503,
      clientMessage: 'Simulation state store is unavailable',
    });
  }
}
