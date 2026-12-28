import { describe, expect, it } from 'vitest';

import { checkCellPlacement, type MovingMapObject } from './map-placement';

const map = {
  width: 4,
  height: 3,
  obstacles: [{ x: 1, y: 0 }],
  stations: [{ id: 's1', name: 'S1', x: 2, y: 0 }],
  robots: [{ id: 'r1', name: 'R1', x: 3, y: 0 }],
};

describe('checkCellPlacement', () => {
  it.each([
    { x: 0, y: 0 },
    { x: 3, y: 2 },
  ])('разрешает свободную клетку $x, $y', (cell) => {
    expect(checkCellPlacement(map, cell)).toEqual({ valid: true });
  });

  it.each([
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 4, y: 0 },
    { x: 0, y: 3 },
    { x: 0.5, y: 0 },
  ])('отклоняет координаты $x, $y', (cell) => {
    expect(checkCellPlacement(map, cell)).toEqual({ valid: false, reason: 'out-of-bounds' });
  });

  const moves: {
    moving: MovingMapObject;
    cell: { x: number; y: number };
    other: MovingMapObject;
  }[] = [
    {
      moving: { kind: 'obstacle', from: { x: 1, y: 0 } },
      cell: map.obstacles[0]!,
      other: { kind: 'obstacle', from: { x: 0, y: 1 } },
    },
    {
      moving: { kind: 'station', id: 's1' },
      cell: map.stations[0]!,
      other: { kind: 'station', id: 's2' },
    },
    {
      moving: { kind: 'robot', id: 'r1' },
      cell: map.robots[0]!,
      other: { kind: 'robot', id: 'r2' },
    },
  ];

  it.each(moves)(
    'исключает только сам перемещаемый объект ($moving.kind)',
    ({ moving, cell, other }) => {
      const occupied = { valid: false, reason: 'occupied', occupant: moving.kind };
      expect(checkCellPlacement(map, cell)).toEqual(occupied);
      expect(checkCellPlacement(map, cell, other)).toEqual(occupied);
      expect(checkCellPlacement(map, cell, moving)).toEqual({ valid: true });
    },
  );
});
