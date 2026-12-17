import type { LoggerPort } from '../../../../common/application/logger.port';

import type { InterruptedSimulationRun, SimulationRun } from '../../domain/simulation-run';

import { SimulationStateConflictError, type SimulationLifecycleCommand } from '../errors';

import type { SimulationStateStore } from '../ports';

import { executeStoreOperation } from './execute-store-operation';

export async function resolveSimulationRunHeartbeat(
  store: SimulationStateStore,
  logger: LoggerPort,
  warehouseId: string,
  token: string,
  command: SimulationLifecycleCommand,
  current: SimulationRun | null,
): Promise<SimulationRun | null> {
  if (current?.status !== 'running') {
    return current;
  }

  const heartbeatActive = await executeStoreOperation(
    logger,
    warehouseId,
    command,
    'heartbeat',
    () => store.hasActiveHeartbeat(warehouseId, current),
  );

  if (heartbeatActive) {
    return current;
  }

  const interrupted: InterruptedSimulationRun = {
    id: current.id,
    warehouseId: current.warehouseId,
    status: 'interrupted',
    state: current.state,
  };

  const result = await executeStoreOperation(logger, warehouseId, command, 'write', () =>
    store.compareAndSet(warehouseId, token, current, interrupted),
  );

  if (result !== 'applied') {
    throw new SimulationStateConflictError(warehouseId, result);
  }

  logger.warn(`simulation.${command}.interrupted`, {
    warehouseId,
    runId: current.id,
    executionId: current.executionId,
    ownerInstanceId: current.ownerInstanceId,
  });

  return interrupted;
}
