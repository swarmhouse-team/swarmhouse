import type { SimulationStatus } from '../../domain/simulation-run';
import { SimulationApplicationError } from './simulation-application.error';

export type SimulationLifecycleCommand = 'start' | 'pause' | 'stop';

export class SimulationInvalidTransitionError extends SimulationApplicationError {
  constructor(
    public readonly warehouseId: string,
    public readonly command: SimulationLifecycleCommand,
    public readonly status: SimulationStatus,
  ) {
    super(
      'SIMULATION_INVALID_TRANSITION',
      `Cannot ${command} simulation in ${status} status`,
      { warehouseId, command, status },
      undefined,
      { clientStatus: 409 },
    );
  }
}
