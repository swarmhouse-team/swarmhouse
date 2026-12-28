import { validWarehouseMap } from '@robots/shared';
import { describe, expect, it } from 'vitest';
import { nearestFreeCellToCenter } from './map-draft';

describe('nearestFreeCellToCenter', () => {
  const map = {
    ...validWarehouseMap,
    width: 3,
    height: 3,
    obstacles: [],
    stations: [],
    robots: [],
  };
  it('выбирает центр и ближайшую свободную клетку при занятом центре', () => {
    expect(nearestFreeCellToCenter(map)).toEqual({ x: 1, y: 1 });
    expect(nearestFreeCellToCenter({ ...map, obstacles: [{ x: 1, y: 1 }] })).toEqual({
      x: 1,
      y: 0,
    });
  });
  it('возвращает null для заполненной карты', () => {
    expect(
      nearestFreeCellToCenter({ ...map, width: 1, height: 1, obstacles: [{ x: 0, y: 0 }] }),
    ).toBeNull();
  });
});
