import { describe, it, expect } from 'vitest';

import type { RobotConfig } from '../contracts';
import type { SimulationInitConfig } from './types';

import { createSimulation } from './createSimulation';

function createRobotConfig(overrides: Partial<RobotConfig> = {}): RobotConfig {
  return {
    id: 'robot-1',
    name: 'Robot 1',
    initialPosition: { x: 1, y: 1 },
    initialDirection: 'RIGHT',
    homePosition: { x: 0, y: 0 },
    homeDirection: 'UP',
    ...overrides,
  };
}

function createInitConfig(overrides: Partial<SimulationInitConfig> = {}): SimulationInitConfig {
  return {
    config: {
      cargoHandlingTicks: 2,
      maxSearchTicks: 100,
    },
    grid: {
      width: 10,
      height: 10,
      obstacles: [],
      stations: [],
    },
    robotConfigs: [createRobotConfig()],
    ...overrides,
  };
}

describe('createSimulation', () => {
  describe('successful initialization', () => {
    it('should create a simulation with valid configuration', () => {
      const result = createSimulation(createInitConfig());

      expect(result.success).toBe(true);
    });

    it('should initialize the simulation at tick zero', () => {
      const result = createSimulation(createInitConfig());

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.tick).toBe(0);
    });

    it('should preserve simulation configuration', () => {
      const initConfig = createInitConfig();
      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.config).toEqual(initConfig.config);
    });

    it('should preserve the grid and initialize connectivity', () => {
      const initConfig = createInitConfig();
      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.grid).toEqual({
        ...initConfig.grid,
        connectivity: {
          componentCount: 1,
          componentIds: new Array<number>(100).fill(1),
          stationComponents: {},
        },
      });
    });

    it('should calculate connectivity for disconnected areas and stations', () => {
      const initConfig = createInitConfig({
        grid: {
          width: 5,
          height: 3,
          obstacles: [
            { x: 2, y: 0 },
            { x: 2, y: 1 },
            { x: 2, y: 2 },
          ],
          stations: [
            {
              id: 'station-A',
              serviceCells: [
                { x: 1, y: 0 },
                { x: 3, y: 0 },
              ],
            },
            {
              id: 'station-B',
              serviceCells: [{ x: 4, y: 2 }],
            },
            {
              id: 'station-C',
              serviceCells: [{ x: 0, y: 2 }],
            },
          ],
        },
      });

      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.grid.connectivity).toEqual({
        componentCount: 2,
        componentIds: [1, 1, 0, 2, 2, 1, 1, 0, 2, 2, 1, 1, 0, 2, 2],
        stationComponents: {
          'station-A': [1, 2],
          'station-B': [2],
          'station-C': [1],
        },
      });
    });

    it('should preserve robot configurations', () => {
      const initConfig = createInitConfig();
      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.robotConfigs).toEqual(initConfig.robotConfigs);
    });

    it('should initialize robot state from robot configuration', () => {
      const result = createSimulation(createInitConfig());

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.robots).toEqual([
        {
          id: 'robot-1',
          position: { x: 1, y: 1 },
          direction: 'RIGHT',
          status: 'idle',
        },
      ]);
    });

    it('should initialize multiple robots', () => {
      const initConfig = createInitConfig({
        robotConfigs: [
          createRobotConfig(),
          createRobotConfig({
            id: 'robot-2',
            name: 'Robot 2',
            initialPosition: { x: 3, y: 3 },
            initialDirection: 'DOWN',
            homePosition: { x: 4, y: 4 },
            homeDirection: 'LEFT',
          }),
        ],
      });

      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.robots).toEqual([
        {
          id: 'robot-1',
          position: { x: 1, y: 1 },
          direction: 'RIGHT',
          status: 'idle',
        },
        {
          id: 'robot-2',
          position: { x: 3, y: 3 },
          direction: 'DOWN',
          status: 'idle',
        },
      ]);
    });

    it('should initialize without routes', () => {
      const result = createSimulation(createInitConfig());

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.routes).toEqual([]);
    });

    it('should initialize without tasks', () => {
      const result = createSimulation(createInitConfig());

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.tasks).toEqual([]);
    });

    it('should initialize without robots', () => {
      const result = createSimulation(
        createInitConfig({
          robotConfigs: [],
        }),
      );

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.robots).toEqual([]);
      expect(result.state.robotConfigs).toEqual([]);
    });

    it('should create an independent robot position object', () => {
      const robotConfig = createRobotConfig();

      const result = createSimulation(
        createInitConfig({
          robotConfigs: [robotConfig],
        }),
      );

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.robots[0].position).toEqual(robotConfig.initialPosition);

      expect(result.state.robots[0].position).not.toBe(robotConfig.initialPosition);
    });

    it('should create independent simulation states', () => {
      const initConfig = createInitConfig();

      const first = createSimulation(initConfig);
      const second = createSimulation(initConfig);

      if (!first.success || !second.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(first.state).toEqual(second.state);
      expect(first.state).not.toBe(second.state);

      expect(first.state.robots).not.toBe(second.state.robots);
      expect(first.state.robots[0]).not.toBe(second.state.robots[0]);

      expect(first.state.robots[0].position).not.toBe(second.state.robots[0].position);

      expect(first.state.routes).not.toBe(second.state.routes);
      expect(first.state.tasks).not.toBe(second.state.tasks);
    });
    it('should isolate simulation configuration from external changes', () => {
      const initConfig = createInitConfig();

      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.config).not.toBe(initConfig.config);

      initConfig.config.cargoHandlingTicks = 10;
      initConfig.config.maxSearchTicks = 200;

      expect(result.state.config).toEqual({
        cargoHandlingTicks: 2,
        maxSearchTicks: 100,
      });
    });

    it('should isolate the grid and its nested objects from external changes', () => {
      const obstacle = { x: 4, y: 4 };
      const serviceCell = { x: 5, y: 5 };

      const station = {
        id: 'station-1',
        serviceCells: [serviceCell],
      };

      const obstacles = [obstacle];
      const stations = [station];

      const initConfig = createInitConfig({
        grid: {
          width: 10,
          height: 10,
          obstacles,
          stations,
        },
      });

      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      const originalGrid = structuredClone(initConfig.grid);

      expect(result.state.grid).not.toBe(initConfig.grid);

      expect(result.state.grid.obstacles).not.toBe(obstacles);
      expect(result.state.grid.obstacles[0]).not.toBe(obstacle);

      expect(result.state.grid.stations).not.toBe(stations);
      expect(result.state.grid.stations[0]).not.toBe(station);

      expect(result.state.grid.stations[0].serviceCells).not.toBe(station.serviceCells);

      expect(result.state.grid.stations[0].serviceCells[0]).not.toBe(serviceCell);

      initConfig.grid.width = 20;
      initConfig.grid.height = 20;

      obstacle.x = 7;

      serviceCell.y = 8;
      station.id = 'modified-station';

      obstacles.push({ x: 8, y: 8 });
      stations.push({
        id: 'station-2',
        serviceCells: [{ x: 9, y: 9 }],
      });

      station.serviceCells.push({ x: 6, y: 6 });

      const expectedComponentIds = new Array<number>(100).fill(1);
      expectedComponentIds[44] = 0;

      expect(result.state.grid).toEqual({
        ...originalGrid,
        connectivity: {
          componentCount: 1,
          componentIds: expectedComponentIds,
          stationComponents: {
            'station-1': [1],
          },
        },
      });
    });

    it('should isolate robot configurations from external changes', () => {
      const robotConfig = createRobotConfig();
      const robotConfigs = [robotConfig];

      const initConfig = createInitConfig({
        robotConfigs,
      });

      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      const originalRobotConfigs = structuredClone(robotConfigs);
      const originalRobots = structuredClone(result.state.robots);

      expect(result.state.robotConfigs).not.toBe(robotConfigs);
      expect(result.state.robotConfigs[0]).not.toBe(robotConfig);

      expect(result.state.robotConfigs[0].initialPosition).not.toBe(robotConfig.initialPosition);

      expect(result.state.robotConfigs[0].homePosition).not.toBe(robotConfig.homePosition);

      robotConfig.id = 'modified-robot';
      robotConfig.name = 'Modified Robot';

      robotConfig.initialPosition.x = 5;
      robotConfig.homePosition.y = 6;

      robotConfig.initialDirection = 'DOWN';
      robotConfig.homeDirection = 'LEFT';

      robotConfigs.push(
        createRobotConfig({
          id: 'robot-2',
        }),
      );

      expect(result.state.robotConfigs).toEqual(originalRobotConfigs);
      expect(result.state.robots).toEqual(originalRobots);
    });

    it('should not share nested configuration objects between simulations', () => {
      const initConfig = createInitConfig({
        grid: {
          width: 10,
          height: 10,
          obstacles: [{ x: 4, y: 4 }],
          stations: [
            {
              id: 'station-1',
              serviceCells: [{ x: 5, y: 5 }],
            },
          ],
        },
      });

      const first = createSimulation(initConfig);
      const second = createSimulation(initConfig);

      if (!first.success || !second.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(first.state).toEqual(second.state);

      expect(first.state.config).not.toBe(second.state.config);
      expect(first.state.grid).not.toBe(second.state.grid);
      expect(first.state.grid.connectivity).not.toBe(second.state.grid.connectivity);

      expect(first.state.grid.connectivity.componentIds).not.toBe(
        second.state.grid.connectivity.componentIds,
      );

      expect(first.state.grid.connectivity.stationComponents).not.toBe(
        second.state.grid.connectivity.stationComponents,
      );

      expect(first.state.grid.connectivity.stationComponents['station-1']).not.toBe(
        second.state.grid.connectivity.stationComponents['station-1'],
      );

      expect(first.state.grid.obstacles).not.toBe(second.state.grid.obstacles);

      expect(first.state.grid.obstacles[0]).not.toBe(second.state.grid.obstacles[0]);

      expect(first.state.grid.stations).not.toBe(second.state.grid.stations);

      expect(first.state.grid.stations[0]).not.toBe(second.state.grid.stations[0]);

      expect(first.state.grid.stations[0].serviceCells).not.toBe(
        second.state.grid.stations[0].serviceCells,
      );

      expect(first.state.grid.stations[0].serviceCells[0]).not.toBe(
        second.state.grid.stations[0].serviceCells[0],
      );

      expect(first.state.robotConfigs).not.toBe(second.state.robotConfigs);

      expect(first.state.robotConfigs[0]).not.toBe(second.state.robotConfigs[0]);

      expect(first.state.robotConfigs[0].initialPosition).not.toBe(
        second.state.robotConfigs[0].initialPosition,
      );

      expect(first.state.robotConfigs[0].homePosition).not.toBe(
        second.state.robotConfigs[0].homePosition,
      );
    });

    it('should not mutate the input configuration during initialization', () => {
      const initConfig = createInitConfig({
        grid: {
          width: 10,
          height: 10,
          obstacles: [{ x: 4, y: 4 }],
          stations: [
            {
              id: 'station-1',
              serviceCells: [{ x: 5, y: 5 }],
            },
          ],
        },
      });

      const originalConfig = structuredClone(initConfig);

      const result = createSimulation(initConfig);

      expect(result.success).toBe(true);
      expect(initConfig).toEqual(originalConfig);
    });
  });

  describe('failed initialization', () => {
    it('should reject invalid simulation configuration', () => {
      const result = createSimulation(
        createInitConfig({
          config: {
            cargoHandlingTicks: 0,
            maxSearchTicks: 100,
          },
        }),
      );

      expect(result).toMatchObject({
        success: false,
        errors: [
          {
            code: 'INVALID_CONFIG',
          },
        ],
      });
    });

    it('should reject an invalid grid', () => {
      const result = createSimulation(
        createInitConfig({
          grid: {
            width: 0,
            height: 10,
            obstacles: [],
            stations: [],
          },
        }),
      );

      expect(result).toMatchObject({
        success: false,
        errors: [
          {
            code: 'INVALID_GRID',
          },
        ],
      });
    });

    it('should reject invalid robot configurations', () => {
      const result = createSimulation(
        createInitConfig({
          robotConfigs: [
            createRobotConfig({
              initialPosition: { x: -1, y: 0 },
            }),
          ],
        }),
      );

      expect(result).toMatchObject({
        success: false,
        errors: [
          {
            code: 'INVALID_INITIAL_POSITION',
            robotId: 'robot-1',
          },
        ],
      });
    });

    it('should return configuration and grid errors together', () => {
      const result = createSimulation(
        createInitConfig({
          config: {
            cargoHandlingTicks: 0,
            maxSearchTicks: 100,
          },
          grid: {
            width: 0,
            height: 10,
            obstacles: [],
            stations: [],
          },
        }),
      );

      if (result.success) {
        throw new Error('Simulation initialization should fail');
      }

      expect(result.errors.map((error) => error.code)).toEqual(['INVALID_CONFIG', 'INVALID_GRID']);
    });

    it('should validate robots when configuration is invalid but grid is valid', () => {
      const result = createSimulation(
        createInitConfig({
          config: {
            cargoHandlingTicks: 0,
            maxSearchTicks: 100,
          },
          robotConfigs: [
            createRobotConfig({
              initialPosition: { x: -1, y: 0 },
            }),
          ],
        }),
      );

      if (result.success) {
        throw new Error('Simulation initialization should fail');
      }

      expect(result.errors.map((error) => error.code)).toEqual([
        'INVALID_CONFIG',
        'INVALID_INITIAL_POSITION',
      ]);
    });

    it('should skip robot validation when grid dimensions are invalid', () => {
      const result = createSimulation(
        createInitConfig({
          grid: {
            width: 0,
            height: 10,
            obstacles: [],
            stations: [],
          },
          robotConfigs: [
            createRobotConfig({
              initialPosition: { x: -1, y: 0 },
            }),
          ],
        }),
      );

      if (result.success) {
        throw new Error('Simulation initialization should fail');
      }

      expect(result.errors.map((error) => error.code)).toEqual(['INVALID_GRID']);
    });

    it('should skip robot validation when grid contains other errors', () => {
      const result = createSimulation(
        createInitConfig({
          grid: {
            width: 10,
            height: 10,
            obstacles: [
              { x: 2, y: 2 },
              { x: 2, y: 2 },
            ],
            stations: [],
          },
          robotConfigs: [
            createRobotConfig({
              initialPosition: { x: -1, y: 0 },
            }),
          ],
        }),
      );

      if (result.success) {
        throw new Error('Simulation initialization should fail');
      }

      expect(result.errors.map((error) => error.code)).toEqual(['DUPLICATE_OBSTACLE']);
    });

    it('should not return a simulation state on failure', () => {
      const result = createSimulation(
        createInitConfig({
          config: {
            cargoHandlingTicks: 0,
            maxSearchTicks: 100,
          },
        }),
      );

      expect(result.success).toBe(false);
      expect(result).not.toHaveProperty('state');
    });
  });
});
