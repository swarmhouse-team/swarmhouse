import type { RobotState, RobotRoute, Position } from '../contracts';
import { getDeliverablePickupCells } from './task-reachability';
import type { SimulationState } from '../core';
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
      status: 'NO_PATH';
    }
  | {
      status: 'UNAVAILABLE';
    };

function getAvailableRobots(state: SimulationState): readonly RobotState[] {
  return state.robots.filter(
    (robot) =>
      robot.status === 'idle' &&
      !state.tasks.some((task) => task.status === 'in_progress' && task.robotId === robot.id),
  );
}

function findBestCandidate(
  state: SimulationState,
  pickupCells: readonly Position[],
  config: OrchestratorConfig,
): AssignmentSearchResult {
  const availableRobots = getAvailableRobots(state);

  let bestCandidate: AssignmentCandidate | null = null;
  let noPathCount = 0;

  for (const robot of availableRobots) {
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
      if (routingResult.reason === 'NO_PATH') {
        noPathCount++;
      }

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

  if (state.robots.length > 0 && noPathCount === state.robots.length) {
    return {
      status: 'NO_PATH',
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

  const queuedTasks = result.state.tasks.filter((task) => task.status === 'queued');

  for (const task of queuedTasks) {
    const { grid } = nextResult.state;

    const pickupStation = grid.stations.find((station) => station.id === task.pickupStationId);

    const deliveryStation = grid.stations.find((station) => station.id === task.deliveryStationId);

    if (!pickupStation || !deliveryStation) {
      continue;
    }

    const pickupCells = getDeliverablePickupCells(grid, pickupStation, deliveryStation);

    if (pickupCells.length === 0) {
      nextResult = executeCommand(nextResult, {
        type: 'FAIL_TASK',
        taskId: task.id,
        failureReason: 'NO_PATH',
      });

      continue;
    }

    const searchResult = findBestCandidate(nextResult.state, pickupCells, config);

    if (searchResult.status === 'NO_PATH') {
      nextResult = executeCommand(nextResult, {
        type: 'FAIL_TASK',
        taskId: task.id,
        failureReason: 'NO_PATH',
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

    if (candidate.route.steps.length > 0) {
      nextResult = executeCommand(nextResult, {
        type: 'SET_ROUTE',
        route: candidate.route,
      });
    }
  }

  return nextResult;
}
