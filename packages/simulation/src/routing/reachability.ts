import type { Grid, Position } from '../contracts';
import type { RoutingRequest } from './types';

import { bfs } from '../utils';

function getPositionKey(position: Position): string {
  return `${position.x},${position.y}`;
}

export function isAnyPositionReachable(
  grid: Grid,
  startPosition: Position,
  goalPositions: readonly Position[],
  blockedPositions: readonly Position[] = [],
): boolean {
  const goalKeys = new Set(goalPositions.map(getPositionKey));

  for (const position of bfs(grid, startPosition, blockedPositions)) {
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
