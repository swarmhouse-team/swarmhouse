import type { MovingMapObject, WarehouseMapBody, WarehouseMapCell } from '@robots/shared';

export interface MapDragSource {
  object: MovingMapObject;
  origin: WarehouseMapCell;
}

export function mapDragSourceAt(
  map: WarehouseMapBody,
  cell: WarehouseMapCell,
): MapDragSource | null {
  const atCell = ({ x, y }: WarehouseMapCell) => x === cell.x && y === cell.y;
  for (const kind of ['station', 'robot'] as const) {
    const objects = kind === 'station' ? map.stations : map.robots;
    const object = objects.find(atCell);
    if (object) return { object: { kind, id: object.id }, origin: cell };
  }
  if (map.obstacles.some(atCell)) return { object: { kind: 'obstacle', from: cell }, origin: cell };
  return null;
}
