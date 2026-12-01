import type { RobotState, RobotRoute, Station } from '../contracts';
import type { SimulationState } from '../core';
import { findRoute } from '../routing';
import type { OrchestratorConfig, OrchestratorResult } from './types';
import { executeCommand } from './utils';

type AssignmentCandidate = {
  robotId: string;
  route: RobotRoute;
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
  station: Station,
  config: OrchestratorConfig,
): AssignmentCandidate | null {
  const availableRobots = getAvailableRobots(state);

  let bestCandidate: AssignmentCandidate | null = null;

  for (const robot of availableRobots) {
    const routingResult = findRoute({
      grid: state.grid,
      robot,
      goal: {
        positions: station.serviceCells,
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

  return bestCandidate;
}

export function assignTasks(
  result: OrchestratorResult,
  config: OrchestratorConfig,
): OrchestratorResult {
  let nextResult = result;

  const queuedTasks = result.state.tasks.filter((task) => task.status === 'queued');

  for (const task of queuedTasks) {
    const station = nextResult.state.grid.stations.find(
      (station) => station.id === task.pickupStationId,
    );

    if (!station) {
      continue;
    }

    const candidate = findBestCandidate(nextResult.state, station, config);

    if (!candidate) {
      continue;
    }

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
