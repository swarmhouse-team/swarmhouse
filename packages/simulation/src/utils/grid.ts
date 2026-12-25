import type { Position, GridConfig, Grid } from '../contracts';

import { getPositionIndex } from './position';

export function isInsideGrid(
  position: Position,
  grid: Pick<GridConfig, 'width' | 'height'>,
): boolean {
  return position.x >= 0 && position.x < grid.width && position.y >= 0 && position.y < grid.height;
}

export function isStaticObstacle(position: Position, grid: Grid): boolean {
  if (!isInsideGrid(position, grid)) {
    return false;
  }

  return grid.connectivity.componentIds[getPositionIndex(position, grid.width)] === 0;
}
