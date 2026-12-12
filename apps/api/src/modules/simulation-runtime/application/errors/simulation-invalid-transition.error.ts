import type { SimulationStatus } from '../../domain/simulation-run';

export type SimulationLifecycleCommand = 'start' | 'pause' | 'stop';

export class SimulationInvalidTransitionError extends Error {
  constructor(
    public readonly warehouseId: string,
    public readonly command: SimulationLifecycleCommand,
    public readonly status: SimulationStatus,
  ) {
    super(`Cannot ${command} simulation in ${status} status`);

    this.name = 'SimulationInvalidTransitionError';
  }
}
