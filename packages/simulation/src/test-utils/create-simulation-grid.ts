import type { Grid, SimulationGrid } from '../contracts';

import { buildConnectivityIndex } from '../connectivity';

export function createSimulationGrid(grid: Grid): SimulationGrid {
  return {
    ...grid,
    connectivity: buildConnectivityIndex(grid),
  };
}
