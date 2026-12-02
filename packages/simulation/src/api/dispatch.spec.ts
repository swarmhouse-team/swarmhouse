import { describe, it, expect } from 'vitest';

import { dispatch } from './dispatch';

import type { SimulationState } from '../core';
import type { ApiCommand } from './types';

function createState(overrides: Partial<SimulationState> = {}): SimulationState {
  return {
    tick: 0,
    config: {
      cargoHandlingTicks: 2,
      maxSearchTicks: 100,
    },
    grid: {
      width: 20,
      height: 20,
      obstacles: [],
      stations: [
        {
          id: 'station-1',
          serviceCells: [{ x: 5, y: 5 }],
        },
        {
          id: 'station-2',
          serviceCells: [{ x: 15, y: 15 }],
        },
      ],
    },
    robotConfigs: [],
    robots: [
      {
        id: 'robot-1',
        position: { x: 2, y: 3 },
        direction: 'UP',
        status: 'idle',
      },
    ],
    routes: [],
    tasks: [],
    ...overrides,
  };
}

function createTaskCommand(): ApiCommand {
  return {
    type: 'CREATE_TASK',
    task: {
      id: 'task-1',
      pickupStationId: 'station-1',
      deliveryStationId: 'station-2',
    },
  };
}

describe('dispatch', () => {
  describe('CREATE_TASK', () => {
    it('should create a queued task from an API command', () => {
      const state = createState();

      const result = dispatch(state, createTaskCommand());

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.tasks).toEqual([
          {
            id: 'task-1',
            pickupStationId: 'station-1',
            deliveryStationId: 'station-2',
            status: 'queued',
          },
        ]);

        expect(result.events).toEqual([
          {
            type: 'TASK_CREATED',
            taskId: 'task-1',
          },
        ]);
      }
    });

    it('should propagate station validation errors from Core', () => {
      const state = createState();

      const result = dispatch(state, {
        type: 'CREATE_TASK',
        task: {
          id: 'task-1',
          pickupStationId: 'unknown-station',
          deliveryStationId: 'station-2',
        },
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('STATION_NOT_FOUND');
        expect(result.error.taskId).toBe('task-1');
        expect(result.error.stationId).toBe('unknown-station');
      }
    });
  });

  describe('FAULT_ROBOT', () => {
    it('should fault a robot', () => {
      const state = createState();

      const result = dispatch(state, {
        type: 'FAULT_ROBOT',
        robotId: 'robot-1',
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[0]?.status).toBe('fault');

        expect(result.events).toContainEqual({
          type: 'ROBOT_FAULT',
          robotId: 'robot-1',
        });
      }
    });

    it('should propagate robot not found errors from Core', () => {
      const state = createState();

      const result = dispatch(state, {
        type: 'FAULT_ROBOT',
        robotId: 'unknown-robot',
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('ROBOT_NOT_FOUND');
        expect(result.error.robotId).toBe('unknown-robot');
      }
    });
  });

  describe('RESTORE_ROBOT', () => {
    it('should restore a faulted robot', () => {
      const state = createState({
        robots: [
          {
            id: 'robot-1',
            position: { x: 2, y: 3 },
            direction: 'UP',
            status: 'fault',
          },
        ],
      });

      const result = dispatch(state, {
        type: 'RESTORE_ROBOT',
        robotId: 'robot-1',
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[0]?.status).toBe('idle');

        expect(result.events).toContainEqual({
          type: 'ROBOT_RESTORED',
          robotId: 'robot-1',
        });
      }
    });

    it('should reject restoring a robot that is not faulted', () => {
      const state = createState();

      const result = dispatch(state, {
        type: 'RESTORE_ROBOT',
        robotId: 'robot-1',
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROBOT_STATE');
      }
    });
  });

  describe('Simulation time', () => {
    it('should not advance the simulation tick', () => {
      const state = createState({
        tick: 10,
      });

      const result = dispatch(state, createTaskCommand());

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.tick).toBe(10);
      }
    });
  });

  describe('Immutability', () => {
    it('should not mutate the input state or command', () => {
      const state = createState();
      const command = createTaskCommand();

      const originalState = structuredClone(state);
      const originalCommand = structuredClone(command);

      const result = dispatch(state, command);

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
      expect(command).toEqual(originalCommand);
    });

    it('should not mutate the input state when a command fails', () => {
      const state = createState();
      const originalState = structuredClone(state);

      const result = dispatch(state, {
        type: 'FAULT_ROBOT',
        robotId: 'unknown-robot',
      });

      expect(result.success).toBe(false);
      expect(state).toEqual(originalState);
    });
  });
});
