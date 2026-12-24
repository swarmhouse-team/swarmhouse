import type { Position, Grid, SimulationGrid } from '../contracts';

import { getPositionIndex } from './position';

export function isInsideGrid(position: Position, grid: Pick<Grid, 'width' | 'height'>): boolean {
  return position.x >= 0 && position.x < grid.width && position.y >= 0 && position.y < grid.height;
}

export function isStaticObstacle(position: Position, grid: SimulationGrid): boolean {
  if (!isInsideGrid(position, grid)) {
    return false;
  }

  return grid.connectivity.componentIds[getPositionIndex(position, grid.width)] === 0;
}
