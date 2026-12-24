import type { Position, SimulationGrid } from '../contracts';

import { getPositionIndex, isInsideGrid } from '../utils';

export function getComponentId(grid: SimulationGrid, position: Position): number | undefined {
  if (!isInsideGrid(position, grid)) {
    return undefined;
  }

  const index = getPositionIndex(position, grid.width);
  const componentId = grid.connectivity.componentIds[index];

  return componentId === 0 ? undefined : componentId;
}

export function arePositionsConnected(
  grid: SimulationGrid,
  first: Position,
  second: Position,
): boolean {
  const firstComponentId = getComponentId(grid, first);

  if (firstComponentId === undefined) {
    return false;
  }

  return firstComponentId === getComponentId(grid, second);
}
