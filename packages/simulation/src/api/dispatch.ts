import { applyCommand } from '../core';

import type { SimulationState, CommandResult } from '../core';
import type { ApiCommand } from './types';

export function dispatch(state: SimulationState, command: ApiCommand): CommandResult {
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
