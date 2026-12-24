import type { Task, Position, RobotState, RobotWaitingReason } from '../contracts';
import type { SimulationState } from '../core';
import { getComponentId } from '../connectivity';
import { findRoute } from '../routing';
import type { OrchestratorConfig, OrchestratorResult } from './types';
import { executeCommand } from './utils';

function getTasksRequiringRoute(state: SimulationState): readonly Task[] {
  return state.tasks.filter((task) => {
    if (task.status !== 'in_progress') {
      return false;
    }

    if (task.phase !== 'TO_PICKUP' && task.phase !== 'TO_DELIVERY') {
      return false;
    }

    const robot = state.robots.find((robot) => robot.id === task.robotId);

    if (!robot || robot.status === 'fault') {
      return false;
    }

    const hasActiveRoute = state.routes.some((route) => route.robotId === robot.id);

    return !hasActiveRoute;
  });
}

function getTargetPositions(
  state: SimulationState,
  task: Task,
  robot: RobotState,
): readonly Position[] | undefined {
  if (task.status !== 'in_progress') {
    return undefined;
  }

  const { grid } = state;

  if (task.phase === 'TO_PICKUP') {
    const pickupStation = grid.stations.find((station) => station.id === task.pickupStationId);

    const { stationComponents } = grid.connectivity;

    if (!pickupStation || !Object.hasOwn(stationComponents, task.deliveryStationId)) {
      return undefined;
    }

    const robotComponentId = getComponentId(grid, robot.position);
    const deliveryComponents = stationComponents[task.deliveryStationId];

    if (robotComponentId === undefined || !deliveryComponents?.includes(robotComponentId)) {
      return [];
    }

    return pickupStation.serviceCells;
  }

  if (task.phase === 'TO_DELIVERY') {
    return grid.stations.find((station) => station.id === task.deliveryStationId)?.serviceCells;
  }

  return undefined;
}

function handleRoutingFailure(
  result: OrchestratorResult,
  task: Task,
  robot: RobotState,
  reason: 'NO_PATH' | 'BLOCKED' | 'SEARCH_LIMIT',
): OrchestratorResult {
  if (reason === 'NO_PATH') {
    return executeCommand(result, {
      type: 'FAIL_TASK',
      taskId: task.id,
      failureReason: 'NO_PATH',
    });
  }

  const waitingReason: RobotWaitingReason = reason === 'BLOCKED' ? 'BLOCKED' : 'WAITING_FOR_PATH';

  if (robot.status === 'waiting' && robot.waitingReason === waitingReason) {
    return result;
  }

  return executeCommand(result, {
    type: 'SET_ROBOT_WAITING',
    robotId: robot.id,
    reason: waitingReason,
  });
}
export function planTaskRoutes(
  result: OrchestratorResult,
  config: OrchestratorConfig,
): OrchestratorResult {
  let nextResult = result;

  const tasks = getTasksRequiringRoute(result.state);

  for (const task of tasks) {
    const robot = nextResult.state.robots.find((robot) => robot.id === task.robotId);

    if (!robot) {
      continue;
    }

    const targetPositions = getTargetPositions(nextResult.state, task, robot);

    if (!targetPositions) {
      continue;
    }

    if (targetPositions.length === 0) {
      nextResult = handleRoutingFailure(nextResult, task, robot, 'NO_PATH');

      continue;
    }

    const routingResult = findRoute({
      grid: nextResult.state.grid,
      robot,
      goal: {
        positions: targetPositions,
      },
      currentTick: nextResult.state.tick,
      robots: nextResult.state.robots,
      routes: nextResult.state.routes,
      maxSearchTicks: config.maxSearchTicks,
    });

    if (!routingResult.success) {
      nextResult = handleRoutingFailure(nextResult, task, robot, routingResult.reason);

      continue;
    }

    if (routingResult.route.steps.length === 0) {
      if (robot.status === 'waiting') {
        nextResult = executeCommand(nextResult, {
          type: 'RESUME_ROBOT',
          robotId: robot.id,
        });
      }

      continue;
    }

    nextResult = executeCommand(nextResult, {
      type: 'SET_ROUTE',
      route: routingResult.route,
    });
  }

  return nextResult;
}
