import {
  checkCellPlacement,
  type MovingMapObject,
  type WarehouseMapBody,
  type WarehouseMapCell,
} from '@robots/shared';

type ObjectKind = MovingMapObject['kind'];

/** При равном расстоянии выбираем первую клетку сверху вниз, слева направо. */
export function nearestFreeCellToCenter(map: WarehouseMapBody): WarehouseMapCell | null {
  const centerX = (map.width - 1) / 2;
  const centerY = (map.height - 1) / 2;
  let nearest: WarehouseMapCell | null = null;
  let bestDistance = Infinity;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const distance = (x - centerX) ** 2 + (y - centerY) ** 2;
      if (distance < bestDistance && checkCellPlacement(map, { x, y }).valid) {
        nearest = { x, y };
        bestDistance = distance;
      }
    }
  }
  return nearest;
}

export function nextObjectName(map: WarehouseMapBody, kind: 'robot' | 'station') {
  const objects = kind === 'robot' ? map.robots : map.stations;
  const prefix = kind === 'robot' ? 'R' : 'Станция ';
  const names = new Set(objects.map((object) => object.name));
  let number = objects.length + 1;
  while (names.has(prefix + number)) number++;
  return prefix + number;
}

export function addMapObject(
  map: WarehouseMapBody,
  kind: ObjectKind,
  cell: WarehouseMapCell,
): WarehouseMapBody {
  if (!checkCellPlacement(map, cell).valid) return map;
  const position = { x: cell.x, y: cell.y };
  if (kind === 'obstacle') return { ...map, obstacles: [...map.obstacles, position] };
  const key = kind === 'robot' ? 'robots' : 'stations';
  const object = { ...position, id: crypto.randomUUID(), name: nextObjectName(map, kind) };
  return { ...map, [key]: [...map[key], object] };
}

export function moveMapObject(
  map: WarehouseMapBody,
  moving: MovingMapObject,
  cell: WarehouseMapCell,
): WarehouseMapBody {
  if (!checkCellPlacement(map, cell, moving).valid) return map;
  if (moving.kind === 'obstacle') {
    const source = map.obstacles.find(({ x, y }) => x === moving.from.x && y === moving.from.y);
    if (!source || (source.x === cell.x && source.y === cell.y)) return map;
    return {
      ...map,
      obstacles: map.obstacles.map((item) => (item === source ? { x: cell.x, y: cell.y } : item)),
    };
  }
  const key = moving.kind === 'robot' ? 'robots' : 'stations';
  const source = map[key].find(({ id }) => id === moving.id);
  if (!source || (source.x === cell.x && source.y === cell.y)) return map;
  return {
    ...map,
    [key]: map[key].map((item) => (item === source ? { ...item, x: cell.x, y: cell.y } : item)),
  };
}
