import { describe, expect, it } from 'vitest';

import type { GridConfig } from '../contracts';

import { buildConnectivityIndex } from './build-connectivity-index';

function createGrid(overrides: Partial<GridConfig> = {}): GridConfig {
  return {
    width: 3,
    height: 3,
    obstacles: [],
    stations: [],
    ...overrides,
  };
}

describe('buildConnectivityIndex', () => {
  // Grid connectivity

  it('should create one component for a grid without obstacles', () => {
    const grid = createGrid();

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 1,
      componentIds: [1, 1, 1, 1, 1, 1, 1, 1, 1],
      stationComponents: {},
    });
  });

  it('should create one component for a single free cell', () => {
    const grid = createGrid({
      width: 1,
      height: 1,
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 1,
      componentIds: [1],
      stationComponents: {},
    });
  });

  it('should return zero components when all cells are obstacles', () => {
    const grid = createGrid({
      width: 2,
      height: 2,
      obstacles: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 0,
      componentIds: [0, 0, 0, 0],
      stationComponents: {},
    });
  });

  it('should separate components divided by a vertical wall', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 2,
      componentIds: [1, 0, 2, 1, 0, 2, 1, 0, 2],
      stationComponents: {},
    });
  });

  it('should separate components divided by a horizontal wall', () => {
    const grid = createGrid({
      obstacles: [
        { x: 0, y: 1 },
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 2,
      componentIds: [1, 1, 1, 0, 0, 0, 2, 2, 2],
      stationComponents: {},
    });
  });

  it('should not connect diagonally adjacent cells', () => {
    const grid = createGrid({
      width: 2,
      height: 2,
      obstacles: [
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 2,
      componentIds: [1, 0, 0, 2],
      stationComponents: {},
    });
  });

  it('should connect areas through a single-cell passage', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 1,
      componentIds: [1, 0, 1, 1, 0, 1, 1, 1, 1],
      stationComponents: {},
    });
  });

  it('should identify multiple isolated components', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
        { x: 2, y: 1 },
        { x: 1, y: 2 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 4,
      componentIds: [1, 0, 2, 0, 0, 0, 3, 0, 4],
      stationComponents: {},
    });
  });

  it('should correctly index a non-square grid', () => {
    const grid = createGrid({
      width: 5,
      height: 2,
      obstacles: [
        { x: 2, y: 0 },
        { x: 2, y: 1 },
        { x: 4, y: 1 },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 2,
      componentIds: [1, 1, 0, 2, 2, 1, 1, 0, 2, 0],
      stationComponents: {},
    });
  });

  // Station connectivity

  it('should not alter grid connectivity when a station spans multiple components', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ],
      stations: [
        {
          id: 'station-1',
          serviceCells: [
            { x: 0, y: 1 },
            { x: 2, y: 1 },
          ],
        },
      ],
    });

    expect(buildConnectivityIndex(grid)).toEqual({
      componentCount: 2,
      componentIds: [1, 0, 2, 1, 0, 2, 1, 0, 2],
      stationComponents: {
        'station-1': [1, 2],
      },
    });
  });

  it('should assign a station to a single component', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-A',
          serviceCells: [{ x: 1, y: 1 }],
        },
      ],
    });

    expect(buildConnectivityIndex(grid).stationComponents).toEqual({
      'station-A': [1],
    });
  });

  it('should exclude duplicate component IDs for a station', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-A',
          serviceCells: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 2, y: 0 },
            { x: 2, y: 1 },
          ],
        },
      ],
    });

    expect(buildConnectivityIndex(grid).stationComponents).toEqual({
      'station-A': [1],
    });
  });

  it('should assign multiple stations to the same component', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-A',
          serviceCells: [{ x: 0, y: 0 }],
        },
        {
          id: 'station-B',
          serviceCells: [{ x: 2, y: 2 }],
        },
      ],
    });

    expect(buildConnectivityIndex(grid).stationComponents).toEqual({
      'station-A': [1],
      'station-B': [1],
    });
  });

  it('should assign stations to different isolated components', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ],
      stations: [
        {
          id: 'station-A',
          serviceCells: [{ x: 0, y: 1 }],
        },
        {
          id: 'station-B',
          serviceCells: [{ x: 2, y: 1 }],
        },
      ],
    });

    expect(buildConnectivityIndex(grid).stationComponents).toEqual({
      'station-A': [1],
      'station-B': [2],
    });
  });

  it('should collect all unique components of each station', () => {
    const grid = createGrid({
      width: 5,
      height: 3,
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
        { x: 3, y: 0 },
        { x: 3, y: 1 },
        { x: 3, y: 2 },
      ],
      stations: [
        {
          id: 'station-A',
          serviceCells: [
            { x: 0, y: 0 },
            { x: 0, y: 1 },
            { x: 2, y: 0 },
          ],
        },
        {
          id: 'station-B',
          serviceCells: [
            { x: 2, y: 1 },
            { x: 4, y: 1 },
            { x: 4, y: 2 },
          ],
        },
      ],
    });

    expect(buildConnectivityIndex(grid).stationComponents).toEqual({
      'station-A': [1, 2],
      'station-B': [2, 3],
    });
  });

  it('should preserve the first occurrence order of station components', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ],
      stations: [
        {
          id: 'station-A',
          serviceCells: [
            { x: 2, y: 0 },
            { x: 0, y: 1 },
            { x: 2, y: 2 },
          ],
        },
      ],
    });

    expect(buildConnectivityIndex(grid).stationComponents).toEqual({
      'station-A': [2, 1],
    });
  });

  // Determinism and immutability

  it('should produce deterministic results', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ],
      stations: [
        {
          id: 'station-A',
          serviceCells: [
            { x: 0, y: 0 },
            { x: 2, y: 0 },
          ],
        },
      ],
    });

    const first = buildConnectivityIndex(grid);
    const second = buildConnectivityIndex(grid);

    expect(second).toEqual(first);
  });

  it('should not mutate the input grid', () => {
    const grid = createGrid({
      obstacles: [{ x: 1, y: 1 }],
      stations: [
        {
          id: 'station-1',
          serviceCells: [{ x: 0, y: 0 }],
        },
      ],
    });

    const originalGrid = structuredClone(grid);

    buildConnectivityIndex(grid);

    expect(grid).toEqual(originalGrid);
  });
});
