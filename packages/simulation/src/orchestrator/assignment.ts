import type { RobotRoute, Position, Task } from '../contracts';
import type { SimulationState } from '../core';

import { getCommonStationComponentIds, getComponentId } from '../connectivity';
import { findRoute } from '../routing';

import type { OrchestratorConfig, OrchestratorResult } from './types';
import { executeCommand } from './utils';

type AssignmentCandidate = {
  robotId: string;
  route: RobotRoute;
};

type AssignmentSearchResult =
  | {
      status: 'FOUND';
      candidate: AssignmentCandidate;
    }
  | {
      status: 'NO_ROBOT_IN_COMPONENT';
    }
  | {
      status: 'UNAVAILABLE';
    };

function prepareAssignment(state: SimulationState) {
  const queuedTasks: Extract<Task, { status: 'queued' }>[] = [];
  const busyRobotIds = new Set<string>();

  for (const task of state.tasks) {
    if (task.status === 'queued') {
      queuedTasks.push(task);
    }

    if (task.status === 'in_progress') {
      busyRobotIds.add(task.robotId);
    }
  }

  return { queuedTasks, busyRobotIds };
}

function findBestCandidate(
  state: SimulationState,
  pickupCells: readonly Position[],
  commonComponents: ReadonlySet<number>,
  busyRobotIds: ReadonlySet<string>,
  config: OrchestratorConfig,
): AssignmentSearchResult {
  let bestCandidate: AssignmentCandidate | null = null;
  let hasRobotInComponent = false;

  for (const robot of state.robots) {
    const componentId = getComponentId(state.grid, robot.position);

    if (componentId === undefined || !commonComponents.has(componentId)) {
      continue;
    }

    hasRobotInComponent = true;

    if (robot.status !== 'idle' || busyRobotIds.has(robot.id)) {
      continue;
    }

    const routingResult = findRoute({
      grid: state.grid,
      robot,
      goal: {
        positions: pickupCells,
      },
      currentTick: state.tick,
      robots: state.robots,
      routes: state.routes,
      maxSearchTicks: config.maxSearchTicks,
    });

    if (!routingResult.success) {
      continue;
    }

    if (
      bestCandidate === null ||
      routingResult.route.steps.length < bestCandidate.route.steps.length
    ) {
      bestCandidate = {
        robotId: robot.id,
        route: routingResult.route,
      };
    }
  }

  if (bestCandidate !== null) {
    return {
      status: 'FOUND',
      candidate: bestCandidate,
    };
  }

  if (!hasRobotInComponent) {
    return {
      status: 'NO_ROBOT_IN_COMPONENT',
    };
  }

  return {
    status: 'UNAVAILABLE',
  };
}

export function assignTasks(
  result: OrchestratorResult,
  config: OrchestratorConfig,
): OrchestratorResult {
  let nextResult = result;

  const { queuedTasks, busyRobotIds } = prepareAssignment(result.state);

  for (const task of queuedTasks) {
    const { grid } = nextResult.state;

    const commonComponents = getCommonStationComponentIds(
      grid,
      task.pickupStationId,
      task.deliveryStationId,
    );

    if (commonComponents === undefined) {
      continue;
    }

    if (commonComponents.size === 0) {
      nextResult = executeCommand(nextResult, {
        type: 'FAIL_TASK',
        taskId: task.id,
        failureReason: 'NO_PATH',
      });

      continue;
    }

    const pickupStation = grid.stations.find((station) => station.id === task.pickupStationId);

    if (!pickupStation) {
      continue;
    }

    const searchResult = findBestCandidate(
      nextResult.state,
      pickupStation.serviceCells,
      commonComponents,
      busyRobotIds,
      config,
    );

    if (searchResult.status === 'NO_ROBOT_IN_COMPONENT') {
      nextResult = executeCommand(nextResult, {
        type: 'FAIL_TASK',
        taskId: task.id,
        failureReason: 'NO_ROBOT_IN_COMPONENT',
      });

      continue;
    }

    if (searchResult.status === 'UNAVAILABLE') {
      continue;
    }

    const candidate = searchResult.candidate;
    const previousErrorCount = nextResult.errors.length;

    nextResult = executeCommand(nextResult, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: candidate.robotId,
    });

    if (nextResult.errors.length > previousErrorCount) {
      continue;
    }

    busyRobotIds.add(candidate.robotId);

    if (candidate.route.steps.length > 0) {
      nextResult = executeCommand(nextResult, {
        type: 'SET_ROUTE',
        route: candidate.route,
      });
    }
  }

  return nextResult;
}
