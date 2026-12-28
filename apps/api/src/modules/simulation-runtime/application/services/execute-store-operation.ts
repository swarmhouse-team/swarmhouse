import type { LoggerPort } from '../../../../common/application/logger.port';

import { SimulationStateCorruptError } from '../errors/simulation-state-corrupt.error';
import { SimulationStoreUnavailableError } from '../errors/simulation-store-unavailable.error';

import type { SimulationLifecycleCommand } from '../errors/simulation-invalid-transition.error';

export async function executeStoreOperation<T>(
  logger: LoggerPort,
  warehouseId: string,
  command: SimulationLifecycleCommand | 'delete',
  operation: 'read' | 'heartbeat' | 'write',
  execute: () => Promise<T>,
): Promise<T> {
  try {
    return await execute();
  } catch (error: unknown) {
    if (error instanceof SimulationStateCorruptError) {
      logger.error(`simulation.${command}.state_corrupt`, {
        warehouseId,
        operation,
      });

      throw error;
    }

    logger.warn(`simulation.${command}.store_failure`, {
      warehouseId,
      operation,
    });

    if (error instanceof SimulationStoreUnavailableError) {
      throw error;
    }

    throw new SimulationStoreUnavailableError(undefined, error);
  }
}
