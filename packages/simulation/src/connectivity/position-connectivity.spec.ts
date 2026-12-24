import { describe, expect, it } from 'vitest';

import type { SimulationGrid } from '../contracts';

import { arePositionsConnected, getComponentId } from './position-connectivity';

function createGrid(): SimulationGrid {
  return {
    width: 5,
    height: 3,
    obstacles: [
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ],
    stations: [],
    connectivity: {
      componentCount: 2,
      componentIds: [1, 1, 0, 2, 2, 1, 1, 0, 2, 2, 1, 1, 0, 2, 2],
      stationComponents: {},
    },
  };
}

describe('getComponentId', () => {
  it('should return the component ID of the first component', () => {
    const grid = createGrid();

    expect(getComponentId(grid, { x: 0, y: 0 })).toBe(1);
  });

  it('should return the component ID of the second component', () => {
    const grid = createGrid();

    expect(getComponentId(grid, { x: 3, y: 1 })).toBe(2);
  });

  it('should correctly handle the last cell of the grid', () => {
    const grid = createGrid();

    expect(getComponentId(grid, { x: 4, y: 2 })).toBe(2);
  });

  it('should return undefined for an obstacle', () => {
    const grid = createGrid();

    expect(getComponentId(grid, { x: 2, y: 1 })).toBeUndefined();
  });

  it.each([
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 5, y: 0 },
    { x: 0, y: 3 },
    { x: -1, y: 1 },
    { x: 5, y: 1 },
  ])('should return undefined outside the grid: %j', (position) => {
    const grid = createGrid();

    expect(getComponentId(grid, position)).toBeUndefined();
  });
});

describe('arePositionsConnected', () => {
  it('should connect positions in the same component', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 0, y: 0 }, { x: 1, y: 2 })).toBe(true);
  });

  it('should not connect positions in different components', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 0, y: 0 }, { x: 4, y: 0 })).toBe(false);
  });

  it('should connect a passable position to itself', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 1, y: 1 }, { x: 1, y: 1 })).toBe(true);
  });

  it('should reject an obstacle as the first position', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 2, y: 0 }, { x: 1, y: 0 })).toBe(false);
  });

  it('should reject an obstacle as the second position', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 1, y: 0 }, { x: 2, y: 0 })).toBe(false);
  });

  it('should not connect two obstacles', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 2, y: 0 }, { x: 2, y: 2 })).toBe(false);
  });

  it('should not connect an obstacle to itself', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 2, y: 1 }, { x: 2, y: 1 })).toBe(false);
  });

  it('should reject a position outside the grid', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 5, y: 0 }, { x: 0, y: 1 })).toBe(false);
  });

  it('should not connect two positions outside the grid', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: -1, y: 0 }, { x: 5, y: 3 })).toBe(false);
  });

  it('should not connect an obstacle and an outside position', () => {
    const grid = createGrid();

    expect(arePositionsConnected(grid, { x: 2, y: 0 }, { x: -1, y: 0 })).toBe(false);
  });

  it('should produce symmetric results', () => {
    const grid = createGrid();

    const first = { x: 0, y: 1 };
    const second = { x: 4, y: 1 };

    expect(arePositionsConnected(grid, first, second)).toBe(
      arePositionsConnected(grid, second, first),
    );
  });

  it('should not mutate the grid', () => {
    const grid = createGrid();
    const original = structuredClone(grid);

    getComponentId(grid, { x: 0, y: 0 });
    arePositionsConnected(grid, { x: 0, y: 0 }, { x: 4, y: 2 });

    expect(grid).toEqual(original);
  });
});
