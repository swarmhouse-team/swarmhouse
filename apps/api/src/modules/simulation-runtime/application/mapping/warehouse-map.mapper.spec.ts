import { createSimulation } from '@robots/simulation';
import type { SimulationConfig } from '@robots/simulation';

import { describe, expect, it } from 'vitest';

import { toSimulationInitConfig } from './warehouse-map.mapper';

type WarehouseMapSnapshot = Parameters<typeof toSimulationInitConfig>[0];

function makeSnapshot(): WarehouseMapSnapshot {
  return {
    id: 'map-1',
    warehouseId: 'warehouse-1',

    width: 7,
    height: 6,

    obstacles: [{ x: 3, y: 2 }],

    stations: [
      {
        id: 'station-1',
        name: 'Pickup',
        x: 2,
        y: 2,
      },
      {
        id: 'station-2',
        name: 'Delivery',
        x: 5,
        y: 4,
      },
    ],

    robots: [
      {
        id: 'robot-1',
        name: 'Robot 1',
        x: 2,
        y: 1,
      },
    ],
  };
}

function makeConfig(): SimulationConfig {
  return {
    cargoHandlingTicks: 2,
    maxSearchTicks: 100,
  };
}

describe('toSimulationInitConfig', () => {
  it('should map grid dimensions', () => {
    const result = toSimulationInitConfig(makeSnapshot(), makeConfig());

    expect(result.grid.width).toBe(7);
    expect(result.grid.height).toBe(6);
  });

  it('should map only original obstacles', () => {
    const result = toSimulationInitConfig(makeSnapshot(), makeConfig());

    expect(result.grid.obstacles).toEqual([{ x: 3, y: 2 }]);
  });

  it('should map station positions without service cells', () => {
    const result = toSimulationInitConfig(makeSnapshot(), makeConfig());

    expect(result.grid.stations).toEqual([
      {
        id: 'station-1',
        position: { x: 2, y: 2 },
      },
      {
        id: 'station-2',
        position: { x: 5, y: 4 },
      },
    ]);
  });

  it('should map robot configurations', () => {
    const result = toSimulationInitConfig(makeSnapshot(), makeConfig());

    expect(result.robotConfigs).toEqual([
      {
        id: 'robot-1',
        name: 'Robot 1',
        initialPosition: { x: 2, y: 1 },
        initialDirection: 'UP',
        homePosition: { x: 2, y: 1 },
        homeDirection: 'UP',
      },
    ]);
  });

  it('should preserve simulation configuration', () => {
    const config = makeConfig();

    const result = toSimulationInitConfig(makeSnapshot(), config);

    expect(result.config).toEqual(config);
    expect(result.config).not.toBe(config);
  });

  it('should support an empty warehouse map', () => {
    const snapshot: WarehouseMapSnapshot = {
      ...makeSnapshot(),
      obstacles: [],
      stations: [],
      robots: [],
    };

    const result = toSimulationInitConfig(snapshot, makeConfig());

    expect(result.grid).toEqual({
      width: 7,
      height: 6,
      obstacles: [],
      stations: [],
    });

    expect(result.robotConfigs).toEqual([]);
  });

  it('should not mutate the source snapshot', () => {
    const snapshot = makeSnapshot();
    const original = structuredClone(snapshot);

    toSimulationInitConfig(snapshot, makeConfig());

    expect(snapshot).toEqual(original);
  });

  it('should create independent objects and arrays', () => {
    const snapshot = makeSnapshot();
    const config = makeConfig();

    const result = toSimulationInitConfig(snapshot, config);

    expect(result.grid.obstacles).not.toBe(snapshot.obstacles);

    expect(result.grid.obstacles[0]).not.toBe(snapshot.obstacles[0]);

    expect(result.grid.stations).not.toBe(snapshot.stations);

    expect(result.robotConfigs).not.toBe(snapshot.robots);

    expect(result.robotConfigs[0]?.initialPosition).not.toBe(result.robotConfigs[0]?.homePosition);
  });
});

describe('Warehouse map simulation integration', () => {
  it('should initialize simulation from a warehouse snapshot', () => {
    const initConfig = toSimulationInitConfig(makeSnapshot(), makeConfig());

    const result = createSimulation(initConfig);

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(JSON.stringify(result.errors));
    }

    expect(result.state.tick).toBe(0);

    expect(result.state.robots).toEqual([
      {
        id: 'robot-1',
        position: { x: 2, y: 1 },
        direction: 'UP',
        status: 'idle',
      },
    ]);

    expect(result.state.routes).toEqual([]);
    expect(result.state.tasks).toEqual([]);
  });

  it('should let the engine add station positions to obstacles', () => {
    const initConfig = toSimulationInitConfig(makeSnapshot(), makeConfig());

    expect(initConfig.grid.obstacles).toEqual([{ x: 3, y: 2 }]);

    const result = createSimulation(initConfig);

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(JSON.stringify(result.errors));
    }

    expect(result.state.grid.obstacles).toEqual([
      { x: 3, y: 2 },
      { x: 2, y: 2 },
      { x: 5, y: 4 },
    ]);
  });

  it('should let the engine calculate station service cells', () => {
    const initConfig = toSimulationInitConfig(makeSnapshot(), makeConfig());

    const result = createSimulation(initConfig);

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error(JSON.stringify(result.errors));
    }

    expect(result.state.grid.stations).toEqual([
      {
        id: 'station-1',
        position: { x: 2, y: 2 },
        serviceCells: [
          { x: 2, y: 1 },
          { x: 2, y: 3 },
          { x: 1, y: 2 },
        ],
      },
      {
        id: 'station-2',
        position: { x: 5, y: 4 },
        serviceCells: [
          { x: 5, y: 3 },
          { x: 6, y: 4 },
          { x: 5, y: 5 },
          { x: 4, y: 4 },
        ],
      },
    ]);
  });

  it('should let the engine reject a fully blocked station', () => {
    const snapshot: WarehouseMapSnapshot = {
      ...makeSnapshot(),

      robots: [],

      obstacles: [
        { x: 2, y: 1 },
        { x: 3, y: 2 },
        { x: 2, y: 3 },
        { x: 1, y: 2 },
      ],

      stations: [
        {
          id: 'station-1',
          name: 'Blocked station',
          x: 2,
          y: 2,
        },
      ],
    };

    const initConfig = toSimulationInitConfig(snapshot, makeConfig());

    const result = createSimulation(initConfig);

    expect(result.success).toBe(false);

    if (result.success) {
      throw new Error('Expected initialization failure');
    }

    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'INVALID_SERVICE_CELL',
          stationId: 'station-1',
        }),
      ]),
    );
  });
});
