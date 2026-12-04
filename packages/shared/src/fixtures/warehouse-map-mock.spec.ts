import { describe, expect, it } from 'vitest';

import { warehouseMapBodySchema } from '../contracts';
import { warehouseMapMock } from './warehouse-map-mock';

describe('warehouseMapMock', () => {
  it('проходит warehouseMapBodySchema', () => {
    expect(() => warehouseMapBodySchema.parse(warehouseMapMock)).not.toThrow();
  });

  it('не ставит объекты в одну клетку', () => {
    const cells = [
      ...warehouseMapMock.obstacles,
      ...warehouseMapMock.robots,
      ...warehouseMapMock.stations,
    ].map((cell) => `${cell.x},${cell.y}`);

    expect(new Set(cells).size).toBe(cells.length);
  });

  it('содержит 48 препятствий, 3 робота и 3 станции как в макете', () => {
    expect(warehouseMapMock.obstacles).toHaveLength(48);
    expect(warehouseMapMock.robots).toHaveLength(3);
    expect(warehouseMapMock.stations).toHaveLength(3);
  });
});
