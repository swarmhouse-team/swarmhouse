import type { Grid, GridConfig, Position, Station } from '../contracts';

const NEIGHBOR_OFFSETS: readonly Position[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function positionKey(position: Position): string {
  return `${position.x},${position.y}`;
}

export function prepareGrid(config: GridConfig): Grid {
  const { width, height } = config;

  const obstacles: Position[] = [
    ...config.obstacles.map((position) => ({ ...position })),
    ...config.stations.map((station) => ({
      ...station.position,
    })),
  ];

  const blockedCells = new Set(obstacles.map(positionKey));

  const stations: Station[] = config.stations.map((station) => {
    const serviceCells = NEIGHBOR_OFFSETS.map((offset) => ({
      x: station.position.x + offset.x,
      y: station.position.y + offset.y,
    })).filter(
      (position) =>
        position.x >= 0 &&
        position.x < width &&
        position.y >= 0 &&
        position.y < height &&
        !blockedCells.has(positionKey(position)),
    );

    return {
      id: station.id,
      position: { ...station.position },
      serviceCells,
    };
  });

  return {
    width,
    height,
    obstacles,
    stations,
  };
}
