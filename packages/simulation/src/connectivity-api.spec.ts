import { describe, expect, it } from 'vitest';

import {
  createGrid,
  getComponentId,
  areStationsConnected,
  getCommonStationComponentIds,
} from './index';

import type { GridConfig, Grid, Position, SimulationInitErrorCode } from './index';

function createGridConfig(overrides: Partial<GridConfig> = {}): GridConfig {
  return {
    width: 5,
    height: 3,
    obstacles: [
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ],
    stations: [
      {
        id: 'station-a',
        serviceCells: [{ x: 0, y: 0 }],
      },
      {
        id: 'station-b',
        serviceCells: [{ x: 1, y: 2 }],
      },
      {
        id: 'station-c',
        serviceCells: [{ x: 4, y: 0 }],
      },
      {
        id: 'station-d',
        serviceCells: [
          { x: 1, y: 1 },
          { x: 3, y: 1 },
        ],
      },
    ],
    ...overrides,
  };
}

function createTestGrid(config: GridConfig = createGridConfig()): Grid {
  const result = createGrid(config);

  if (!result.success) {
    throw new Error(`Grid creation failed: ${JSON.stringify(result.errors)}`);
  }

  return result.grid;
}

function expectGridError(config: GridConfig, code: SimulationInitErrorCode): void {
  const result = createGrid(config);

  expect(result.success).toBe(false);

  if (result.success) {
    throw new Error('Expected grid creation to fail');
  }

  expect(result.errors).toContainEqual(expect.objectContaining({ code }));
}

describe('Connectivity public API', () => {
  describe('createGrid', () => {
    it('should create a grid without starting a simulation', () => {
      const grid = createTestGrid();

      expect(grid.width).toBe(5);
      expect(grid.height).toBe(3);
      expect(grid.connectivity.componentCount).toBe(2);
      expect(grid.connectivity.componentIds).toHaveLength(15);
    });

    it('should create a grid without obstacles and stations', () => {
      const grid = createTestGrid(
        createGridConfig({
          obstacles: [],
          stations: [],
        }),
      );

      expect(grid.connectivity.componentCount).toBe(1);
      expect(grid.connectivity.stationComponents).toEqual({});
    });

    it('should not mutate the input configuration', () => {
      const config = createGridConfig();
      const original = structuredClone(config);

      createTestGrid(config);

      expect(config).toEqual(original);
    });

    it('should not share nested objects with the input configuration', () => {
      const config = createGridConfig();
      const grid = createTestGrid(config);

      expect(grid.obstacles).not.toBe(config.obstacles);
      expect(grid.obstacles[0]).not.toBe(config.obstacles[0]);

      expect(grid.stations).not.toBe(config.stations);
      expect(grid.stations[0]).not.toBe(config.stations[0]);

      expect(grid.stations[0].serviceCells).not.toBe(config.stations[0].serviceCells);

      expect(grid.stations[0].serviceCells[0]).not.toBe(config.stations[0].serviceCells[0]);
    });

    it('should create independent grids from the same configuration', () => {
      const config = createGridConfig();

      const first = createTestGrid(config);
      const second = createTestGrid(config);

      expect(first).toEqual(second);
      expect(first).not.toBe(second);

      expect(first.obstacles).not.toBe(second.obstacles);
      expect(first.stations).not.toBe(second.stations);

      expect(first.connectivity).not.toBe(second.connectivity);

      expect(first.connectivity.componentIds).not.toBe(second.connectivity.componentIds);

      expect(first.connectivity.stationComponents).not.toBe(second.connectivity.stationComponents);

      expect(first.connectivity.stationComponents['station-a']).not.toBe(
        second.connectivity.stationComponents['station-a'],
      );
    });
  });

  describe('Grid validation', () => {
    it.each([
      { width: 0, height: 3 },
      { width: 5, height: 0 },
      { width: -1, height: 3 },
      { width: 5, height: -1 },
      { width: 1.5, height: 3 },
      { width: 5, height: 1.5 },
    ])('should reject invalid grid dimensions: %j', (dimensions) => {
      expectGridError(createGridConfig(dimensions), 'INVALID_GRID');
    });

    it('should reject an obstacle outside the grid', () => {
      expectGridError(
        createGridConfig({
          obstacles: [{ x: 5, y: 0 }],
        }),
        'INVALID_OBSTACLE',
      );
    });

    it('should reject duplicate obstacles', () => {
      expectGridError(
        createGridConfig({
          obstacles: [
            { x: 2, y: 0 },
            { x: 2, y: 0 },
          ],
        }),
        'DUPLICATE_OBSTACLE',
      );
    });

    it('should reject duplicate station IDs', () => {
      expectGridError(
        createGridConfig({
          stations: [
            {
              id: 'station-a',
              serviceCells: [{ x: 0, y: 0 }],
            },
            {
              id: 'station-a',
              serviceCells: [{ x: 1, y: 0 }],
            },
          ],
        }),
        'DUPLICATE_STATION_ID',
      );
    });

    it('should reject a station without service cells', () => {
      expectGridError(
        createGridConfig({
          stations: [
            {
              id: 'station-a',
              serviceCells: [],
            },
          ],
        }),
        'INVALID_SERVICE_CELL',
      );
    });

    it('should reject a service cell outside the grid', () => {
      expectGridError(
        createGridConfig({
          stations: [
            {
              id: 'station-a',
              serviceCells: [{ x: 5, y: 0 }],
            },
          ],
        }),
        'INVALID_SERVICE_CELL',
      );
    });

    it('should reject a service cell on an obstacle', () => {
      expectGridError(
        createGridConfig({
          stations: [
            {
              id: 'station-a',
              serviceCells: [{ x: 2, y: 1 }],
            },
          ],
        }),
        'INVALID_SERVICE_CELL',
      );
    });

    it('should return multiple validation errors in one result', () => {
      const result = createGrid(
        createGridConfig({
          obstacles: [{ x: -1, y: 0 }],
          stations: [
            {
              id: 'station-a',
              serviceCells: [],
            },
          ],
        }),
      );

      if (result.success) {
        throw new Error('Expected grid creation to fail');
      }

      expect(result.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'INVALID_OBSTACLE',
          }),
          expect.objectContaining({
            code: 'INVALID_SERVICE_CELL',
            stationId: 'station-a',
          }),
        ]),
      );
    });
  });

  describe('getComponentId', () => {
    it('should return the component of a passable position', () => {
      const grid = createTestGrid();

      const first = getComponentId(grid, { x: 0, y: 0 });
      const second = getComponentId(grid, { x: 1, y: 2 });
      const third = getComponentId(grid, { x: 4, y: 0 });

      expect(first).toBeDefined();
      expect(second).toBe(first);
      expect(third).toBeDefined();
      expect(third).not.toBe(first);
    });

    it('should return undefined for an obstacle', () => {
      const grid = createTestGrid();

      expect(getComponentId(grid, { x: 2, y: 1 })).toBeUndefined();
    });

    it('should return undefined for a position outside the grid', () => {
      const grid = createTestGrid();

      expect(getComponentId(grid, { x: 5, y: 0 })).toBeUndefined();
    });
  });

  describe('Station connectivity', () => {
    it('should identify connected stations', () => {
      const grid = createTestGrid();

      expect(areStationsConnected(grid, 'station-a', 'station-b')).toBe(true);
    });

    it('should identify stations separated by a wall', () => {
      const grid = createTestGrid();

      expect(areStationsConnected(grid, 'station-a', 'station-c')).toBe(false);
    });

    it('should consider all service cells of a station', () => {
      const grid = createTestGrid();

      expect(areStationsConnected(grid, 'station-a', 'station-d')).toBe(true);
      expect(areStationsConnected(grid, 'station-c', 'station-d')).toBe(true);
    });

    it('should return common station components', () => {
      const grid = createTestGrid();

      const components = getCommonStationComponentIds(grid, 'station-a', 'station-d');

      expect(components).toEqual(new Set([1]));
    });

    it('should return an empty set for disconnected stations', () => {
      const grid = createTestGrid();

      const components = getCommonStationComponentIds(grid, 'station-a', 'station-c');

      expect(components).toEqual(new Set());
    });

    it('should distinguish missing stations from disconnected stations', () => {
      const grid = createTestGrid();

      expect(areStationsConnected(grid, 'station-a', 'unknown')).toBeUndefined();

      expect(getCommonStationComponentIds(grid, 'station-a', 'unknown')).toBeUndefined();
    });

    it('should allow checking robot positions against common station components', () => {
      const grid = createTestGrid();

      const components = getCommonStationComponentIds(grid, 'station-a', 'station-d');

      if (components === undefined) {
        throw new Error('Station components not found');
      }

      const isInCommonComponent = (position: Position): boolean => {
        const componentId = getComponentId(grid, position);

        return componentId !== undefined && components.has(componentId);
      };

      expect(isInCommonComponent({ x: 0, y: 1 })).toBe(true);
      expect(isInCommonComponent({ x: 4, y: 1 })).toBe(false);
    });
  });
});
