import { findRoute } from '../routing';

import type { OrchestratorConfig, OrchestratorResult } from './types';

import { executeCommand } from './utils';

export function planHomeRoutes(
  result: OrchestratorResult,
  config: OrchestratorConfig,
): OrchestratorResult {
  let nextResult = result;

  for (const robot of result.state.robots) {
    if (robot.status !== 'idle') {
      continue;
    }

    const hasActiveTask = nextResult.state.tasks.some(
      (task) => task.robotId === robot.id && task.status === 'in_progress',
    );

    if (hasActiveTask) {
      continue;
    }

    const hasActiveRoute = nextResult.state.routes.some((route) => route.robotId === robot.id);

    if (hasActiveRoute) {
      continue;
    }

    const robotConfig = nextResult.state.robotConfigs.find((item) => item.id === robot.id);

    if (!robotConfig) {
      continue;
    }

    const routingResult = findRoute({
      grid: nextResult.state.grid,
      robot,
      goal: {
        positions: [robotConfig.homePosition],
        direction: robotConfig.homeDirection,
      },
      currentTick: nextResult.state.tick,
      robots: nextResult.state.robots,
      routes: nextResult.state.routes,
      maxSearchTicks: config.maxSearchTicks,
    });

    if (!routingResult.success) {
      continue;
    }

    if (routingResult.route.steps.length === 0) {
      continue;
    }

    nextResult = executeCommand(nextResult, {
      type: 'SET_ROUTE',
      route: routingResult.route,
    });
  }

  return nextResult;
}
