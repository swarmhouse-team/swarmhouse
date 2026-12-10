import type {
  Direction,
  Position,
  SimulationConfig,
  SimulationInitConfig,
} from '@robots/simulation';

import type { GetWarehouseMapResult } from '../../../warehouse/application/queries/get-warehouse-map/get-warehouse-map.types';

type WarehouseMapSnapshot = GetWarehouseMapResult['snapshot'];

const DEFAULT_DIRECTION: Direction = 'UP';

const NEIGHBOR_OFFSETS: readonly Position[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function positionKey(position: Position): string {
  return `${position.x},${position.y}`;
}

function isInsideGrid(position: Position, width: number, height: number): boolean {
  return position.x >= 0 && position.x < width && position.y >= 0 && position.y < height;
}

export function toSimulationInitConfig(
  snapshot: WarehouseMapSnapshot,
  config: SimulationConfig,
): SimulationInitConfig {
  const { width, height } = snapshot;

  const obstacles: Position[] = [
    ...snapshot.obstacles.map(({ x, y }) => ({ x, y })),
    ...snapshot.stations.map(({ x, y }) => ({ x, y })),
  ];

  const blockedCells = new Set(obstacles.map(positionKey));

  const stations = snapshot.stations.map((station) => {
    const serviceCells = NEIGHBOR_OFFSETS.map((offset) => ({
      x: station.x + offset.x,
      y: station.y + offset.y,
    })).filter(
      (position) =>
        isInsideGrid(position, width, height) && !blockedCells.has(positionKey(position)),
    );

    return {
      id: station.id,
      serviceCells,
    };
  });

  const robotConfigs = snapshot.robots.map((robot) => ({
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
  }));

  return {
    config: { ...config },

    grid: {
      width,
      height,
      obstacles,
      stations,
    },

    robotConfigs,
  };
}
