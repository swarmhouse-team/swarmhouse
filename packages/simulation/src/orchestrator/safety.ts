import type { SimulationState } from '../core';
import type { OrchestratorResult } from './types';

import { executeCommand } from './utils';

export function findUnsafeRouteRobotIds(state: SimulationState): readonly string[] {
  const routedRobotIds = new Set(state.routes.map((route) => route.robotId));

  const stationaryCells = new Set<string>();

  for (const robot of state.robots) {
    if (robot.status === 'fault' || !routedRobotIds.has(robot.id)) {
      stationaryCells.add(`${robot.position.x},${robot.position.y}`);
    }
  }

  const unsafeRobotIds: string[] = [];

  for (const route of state.routes) {
    const hasConflict = route.steps.some((step) => {
      if (step.tick <= state.tick) {
        return false;
      }

      const cellKey = `${step.position.x},${step.position.y}`;

      return stationaryCells.has(cellKey);
    });

    if (hasConflict) {
      unsafeRobotIds.push(route.robotId);
    }
  }

  return unsafeRobotIds;
}
export function cancelUnsafeRoutes(result: OrchestratorResult): OrchestratorResult {
  let nextResult = result;

  while (true) {
    const unsafeRobotIds = findUnsafeRouteRobotIds(nextResult.state);

    if (unsafeRobotIds.length === 0) {
      break;
    }

    const previousRouteCount = nextResult.state.routes.length;

    for (const robotId of unsafeRobotIds) {
      const hasActiveTask = nextResult.state.tasks.some(
        (task) => task.robotId === robotId && task.status === 'in_progress',
      );

      if (hasActiveTask) {
        nextResult = executeCommand(nextResult, {
          type: 'SET_ROBOT_WAITING',
          robotId,
          reason: 'BLOCKED',
        });
      } else {
        nextResult = executeCommand(nextResult, {
          type: 'CANCEL_ROUTE',
          robotId,
        });
      }
    }

    if (nextResult.state.routes.length >= previousRouteCount) {
      break;
    }
  }

  return nextResult;
}
