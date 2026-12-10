import type { Direction, SimulationConfig, SimulationInitConfig } from '@robots/simulation';

import type { GetWarehouseMapResult } from '../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.types';

type WarehouseMapSnapshot = GetWarehouseMapResult['snapshot'];

const DEFAULT_DIRECTION: Direction = 'UP';

export function toSimulationInitConfig(
  snapshot: WarehouseMapSnapshot,
  config: SimulationConfig,
): SimulationInitConfig {
  return {
    config: { ...config },

    grid: {
      width: snapshot.width,
      height: snapshot.height,

      obstacles: snapshot.obstacles.map(({ x, y }) => ({
        x,
        y,
      })),

      stations: snapshot.stations.map((station) => ({
        id: station.id,
        position: {
          x: station.x,
          y: station.y,
        },
      })),
    },

    robotConfigs: snapshot.robots.map((robot) => ({
      id: robot.id,
      name: robot.name,

      initialPosition: {
        x: robot.x,
        y: robot.y,
      },

      initialDirection: DEFAULT_DIRECTION,

      homePosition: {
        x: robot.x,
        y: robot.y,
      },

      homeDirection: DEFAULT_DIRECTION,
    })),
  };
}
