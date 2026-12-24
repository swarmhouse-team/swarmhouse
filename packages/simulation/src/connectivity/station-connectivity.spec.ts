import { describe, expect, it } from 'vitest';

import type { SimulationGrid } from '../contracts';

import { areStationsConnected, getCommonStationComponentIds } from './station-connectivity';

function createGrid(): SimulationGrid {
  return {
    width: 7,
    height: 2,
    obstacles: [
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 3, y: 0 },
      { x: 3, y: 1 },
      { x: 5, y: 0 },
      { x: 5, y: 1 },
    ],
    stations: [
      {
        id: 'station-A',
        serviceCells: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 4, y: 0 },
        ],
      },
      {
        id: 'station-B',
        serviceCells: [
          { x: 2, y: 1 },
          { x: 4, y: 1 },
          { x: 6, y: 0 },
        ],
      },
      {
        id: 'station-C',
        serviceCells: [{ x: 6, y: 1 }],
      },
      {
        id: 'station-D',
        serviceCells: [{ x: 0, y: 1 }],
      },
    ],
    connectivity: {
      componentCount: 4,
      componentIds: [1, 0, 2, 0, 3, 0, 4, 1, 0, 2, 0, 3, 0, 4],
      stationComponents: {
        'station-A': [1, 2, 3],
        'station-B': [2, 3, 4],
        'station-C': [4],
        'station-D': [1],
      },
    },
  };
}

describe('getCommonStationComponentIds', () => {
  it('should return all shared components', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'station-A', 'station-B')).toEqual(new Set([2, 3]));
  });

  it('should return a single shared component', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'station-B', 'station-C')).toEqual(new Set([4]));
  });

  it('should return an empty set for disconnected stations', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'station-A', 'station-C')).toEqual(new Set());
  });

  it('should return all components when comparing a station with itself', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'station-A', 'station-A')).toEqual(
      new Set([1, 2, 3]),
    );
  });

  it('should return the same components regardless of station order', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'station-A', 'station-B')).toEqual(
      getCommonStationComponentIds(grid, 'station-B', 'station-A'),
    );
  });

  it('should return undefined when the first station does not exist', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'unknown', 'station-A')).toBeUndefined();
  });

  it('should return undefined when the second station does not exist', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'station-A', 'unknown')).toBeUndefined();
  });

  it('should return undefined when both stations do not exist', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'unknown-A', 'unknown-B')).toBeUndefined();
  });

  it('should not treat inherited object properties as station IDs', () => {
    const grid = createGrid();

    expect(getCommonStationComponentIds(grid, 'toString', 'station-A')).toBeUndefined();
  });

  it('should not mutate the connectivity index', () => {
    const grid = createGrid();
    const original = structuredClone(grid);

    getCommonStationComponentIds(grid, 'station-A', 'station-B');

    expect(grid).toEqual(original);
  });
});

describe('areStationsConnected', () => {
  it('should return true for stations sharing multiple components', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-A', 'station-B')).toBe(true);
  });

  it('should return true for stations sharing one component', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-A', 'station-D')).toBe(true);
  });

  it('should return false for disconnected stations', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-A', 'station-C')).toBe(false);
  });

  it('should return false for stations in separate isolated components', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-C', 'station-D')).toBe(false);
  });

  it('should return true when comparing a station with itself', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-A', 'station-A')).toBe(true);
  });

  it('should return undefined when the first station does not exist', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'unknown', 'station-A')).toBeUndefined();
  });

  it('should return undefined when the second station does not exist', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-A', 'unknown')).toBeUndefined();
  });

  it('should return undefined when both stations do not exist', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'unknown-A', 'unknown-B')).toBeUndefined();
  });

  it('should produce symmetric results', () => {
    const grid = createGrid();

    expect(areStationsConnected(grid, 'station-A', 'station-B')).toBe(
      areStationsConnected(grid, 'station-B', 'station-A'),
    );
  });
});
