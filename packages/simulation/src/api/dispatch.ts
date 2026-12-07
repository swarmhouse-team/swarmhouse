import { applyCommand } from '../core';
import { orchestrate } from '../orchestrator';

import type { SimulationState, CommandResult } from '../core';
import type { ApiCommand, DispatchResult } from './types';

function applyApiCommand(state: SimulationState, command: ApiCommand): CommandResult {
  switch (command.type) {
    case 'CREATE_TASK':
      return applyCommand(state, {
        type: 'CREATE_TASK',
        task: {
          id: command.task.id,
          pickupStationId: command.task.pickupStationId,
          deliveryStationId: command.task.deliveryStationId,
          status: 'queued',
        },
      });

    case 'FAULT_ROBOT':
    case 'RESTORE_ROBOT':
      return applyCommand(state, command);
  }
}

export function dispatch(state: SimulationState, command: ApiCommand): DispatchResult {
  const commandResult = applyApiCommand(state, command);

  if (!commandResult.success) {
    return {
      success: false,
      source: 'CORE',
      error: commandResult.error,
    };
  }

  const orchestratorResult = orchestrate(commandResult.state, {
    maxSearchTicks: commandResult.state.config.maxSearchTicks,
  });

  if (orchestratorResult.errors.length > 0) {
    return {
      success: false,
      source: 'ORCHESTRATOR',
      errors: orchestratorResult.errors,
    };
  }

  return {
    success: true,
    state: orchestratorResult.state,
    events: [...commandResult.events, ...orchestratorResult.events],
  };
}
