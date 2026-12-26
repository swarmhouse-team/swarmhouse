import type { ConnectivityIndex, GridConfig, Position } from '../contracts';

import { bfs, getPositionIndex, getPositionKey } from '../utils';

function buildStationComponents(
  grid: GridConfig,
  componentIds: readonly number[],
): ConnectivityIndex['stationComponents'] {
  return Object.fromEntries(
    grid.stations.map((station) => {
      const components = new Set<number>();

      for (const position of station.serviceCells) {
        const index = getPositionIndex(position, grid.width);
        const componentId = componentIds[index];

        if (componentId !== undefined && componentId > 0) {
          components.add(componentId);
        }
      }

      return [station.id, [...components]];
    }),
  );
}

export function buildConnectivityIndex(grid: GridConfig): ConnectivityIndex {
  const obstacleKeys = new Set(grid.obstacles.map(getPositionKey));

  const componentIds = new Array<number>(grid.width * grid.height).fill(0);

  const isPassable = (position: Position): boolean => !obstacleKeys.has(getPositionKey(position));

  let componentCount = 0;

  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const startPosition = { x, y };
      const index = getPositionIndex(startPosition, grid.width);

      if (componentIds[index] !== 0 || !isPassable(startPosition)) {
        continue;
      }

      componentCount++;

      for (const position of bfs(grid, startPosition, isPassable)) {
        const positionIndex = getPositionIndex(position, grid.width);

        componentIds[positionIndex] = componentCount;
      }
    }
  }

  const stationComponents = buildStationComponents(grid, componentIds);

  return {
    componentIds,
    componentCount,
    stationComponents,
  };
}
