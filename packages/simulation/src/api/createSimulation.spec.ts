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

    it('should preserve the grid', () => {
      const initConfig = createInitConfig();
      const result = createSimulation(initConfig);

      if (!result.success) {
        throw new Error('Simulation initialization failed');
      }

      expect(result.state.grid).toEqual(initConfig.grid);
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
