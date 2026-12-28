import type { WarehouseMapBody, WarehouseMapCell } from './contracts';

type PlacementMap = Pick<
  WarehouseMapBody,
  'width' | 'height' | 'obstacles' | 'stations' | 'robots'
>;

export type MovingMapObject =
  { kind: 'obstacle'; from: WarehouseMapCell } | { kind: 'station' | 'robot'; id: string };

export type CellPlacement =
  | { valid: true }
  | { valid: false; reason: 'out-of-bounds' }
  | { valid: false; reason: 'occupied'; occupant: MovingMapObject['kind'] };

const sameCell = (a: WarehouseMapCell, b: WarehouseMapCell) => a.x === b.x && a.y === b.y;

export function checkCellPlacement(
  map: PlacementMap,
  cell: WarehouseMapCell,
  moving?: MovingMapObject,
): CellPlacement {
  const { x, y } = cell;
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= map.width ||
    y >= map.height
  ) {
    return { valid: false, reason: 'out-of-bounds' };
  }

  const ownObstacle = moving?.kind === 'obstacle' && sameCell(moving.from, cell);
  if (!ownObstacle && map.obstacles.some((obstacle) => sameCell(obstacle, cell))) {
    return { valid: false, reason: 'occupied', occupant: 'obstacle' };
  }
  for (const kind of ['station', 'robot'] as const) {
    const objects = kind === 'station' ? map.stations : map.robots;
    const occupied = objects.some(
      (object) => sameCell(object, cell) && !(moving?.kind === kind && moving.id === object.id),
    );
    if (occupied) return { valid: false, reason: 'occupied', occupant: kind };
  }
  return { valid: true };
}
