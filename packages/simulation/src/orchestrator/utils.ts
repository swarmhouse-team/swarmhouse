import { applyCommand } from '../core';
import type { SimulationCommand } from '../core';
import type { OrchestratorResult } from './types';

export function executeCommand(
  result: OrchestratorResult,
  command: SimulationCommand,
): OrchestratorResult {
  const commandResult = applyCommand(result.state, command);

  if (!commandResult.success) {
    return {
      ...result,
      errors: [
        ...result.errors,
        {
          command,
          error: commandResult.error,
        },
      ],
    };
  }

  return {
    ...result,
    state: commandResult.state,
    events: [...result.events, ...commandResult.events],
  };
}
