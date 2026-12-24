import type { SimulationGrid, Position } from '../contracts';
import type { RoutingRequest } from './types';

import { bfs, getPositionKey, isStaticObstacle } from '../utils';

export function isAnyPositionReachable(
  grid: SimulationGrid,
  startPosition: Position,
  goalPositions: readonly Position[],
  blockedPositions: readonly Position[] = [],
): boolean {
  const goalKeys = new Set(goalPositions.map(getPositionKey));
  const blockedKeys = new Set(blockedPositions.map(getPositionKey));

  blockedKeys.delete(getPositionKey(startPosition));

  const isPassable = (position: Position): boolean =>
    !isStaticObstacle(position, grid) && !blockedKeys.has(getPositionKey(position));

  for (const position of bfs(grid, startPosition, isPassable)) {
    if (goalKeys.has(getPositionKey(position))) {
      return true;
    }
  }

  return false;
}

export function isGoalReachable(
  request: RoutingRequest,
  blockedPositions: readonly Position[] = [],
): boolean {
  return isAnyPositionReachable(
    request.grid,
    request.robot.position,
    request.goal.positions,
    blockedPositions,
  );
}
