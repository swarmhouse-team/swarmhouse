import { SimulationApplicationError } from './simulation-application.error';

export class SimulationStateConflictError extends SimulationApplicationError {
  constructor(
    public readonly warehouseId: string,
    public readonly reason: 'conflict' | 'lock-lost',
  ) {
    super(
      'SIMULATION_STATE_CONFLICT',
      `Simulation state update failed: ${reason}`,
      { warehouseId, reason },
      undefined,
      {
        clientStatus: 409,
        clientMessage: 'Simulation state update conflict',
      },
    );
  }
}
