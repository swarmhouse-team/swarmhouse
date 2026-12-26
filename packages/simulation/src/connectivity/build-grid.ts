import type { Grid, GridConfig } from '../contracts';

import { buildConnectivityIndex } from './build-connectivity-index';

export function buildGrid(config: GridConfig): Grid {
  return {
    ...config,
    obstacles: config.obstacles.map((obstacle) => ({
      ...obstacle,
    })),
    stations: config.stations.map((station) => ({
      ...station,
      serviceCells: station.serviceCells.map((cell) => ({
        ...cell,
      })),
    })),
    connectivity: buildConnectivityIndex(config),
  };
}
