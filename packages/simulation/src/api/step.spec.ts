import { describe, it, expect, vi, afterEach } from 'vitest';

import * as core from '../core';
import * as orchestrator from '../orchestrator';
import * as routing from '../routing';

import type { Grid } from '../contracts';
import type { SimulationState } from '../core';

import { createSimulationGrid } from '../test-utils/create-simulation-grid';
import { step } from './step';
import { dispatch } from './dispatch';

function createState(
  overrides: Partial<Omit<SimulationState, 'grid'>> & { grid?: Grid } = {},
): SimulationState {
  const { grid, ...stateOverrides } = overrides;

  return {
    tick: 0,
    config: {
      cargoHandlingTicks: 2,
      maxSearchTicks: 100,
    },
    grid: createSimulationGrid(
      grid ?? {
        width: 20,
        height: 20,
        obstacles: [],
        stations: [
          { id: 'station-1', serviceCells: [{ x: 2, y: 1 }] },
          { id: 'station-2', serviceCells: [{ x: 15, y: 15 }] },
        ],
      },
    ),
    robotConfigs: [
      {
        id: 'robot-1',
        name: 'Robot 1',
        initialPosition: { x: 2, y: 3 },
        initialDirection: 'UP',
        homePosition: { x: 2, y: 3 },
        homeDirection: 'UP',
      },
    ],
    robots: [{ id: 'robot-1', position: { x: 2, y: 3 }, direction: 'UP', status: 'idle' }],
    routes: [],
    tasks: [],
    ...stateOverrides,
  };
}

// A queued task can remain after dispatch if no robot or route is available.
// Prepare this fixture directly to test the orchestration performed by step.
function createStateWithQueuedTask(): SimulationState {
  return createState({
    tasks: [
      {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        status: 'queued',
      },
    ],
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('step', () => {
  describe('Simulation time', () => {
    it('should advance an empty simulation by one tick', () => {
      const state = createState({ robots: [], robotConfigs: [] });
      const result = step(state);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.state.tick).toBe(1);
        expect(result.events).toEqual([]);
      }
    });
  });

  describe('Parking', () => {
    it('should keep a parked robot at its home position', () => {
      const state = createState();
      const result = step(state);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.state.tick).toBe(1);
        expect(result.state.robots).toEqual(state.robots);
        expect(result.state.routes).toEqual([]);
        expect(result.events).toEqual([]);
      }
    });

    it('should plan and execute a route towards home', () => {
      const state = createState({
        robots: [{ id: 'robot-1', position: { x: 2, y: 5 }, direction: 'UP', status: 'idle' }],
      });
      const result = step(state);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.state.tick).toBe(1);
        expect(result.state.robots[0]?.position).toEqual({ x: 2, y: 4 });
        expect(result.events).toContainEqual({
          type: 'ROBOT_MOVED',
          robotId: 'robot-1',
          position: { x: 2, y: 4 },
          direction: 'UP',
        });
      }
    });
  });

  describe('Task execution', () => {
    it('should assign a queued task and move the robot in the same step', () => {
      const state = createStateWithQueuedTask();
      const result = step(state);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.state.tick).toBe(1);
        expect(result.state.tasks[0]).toMatchObject({
          id: 'task-1',
          status: 'in_progress',
          phase: 'TO_PICKUP',
          robotId: 'robot-1',
        });
        expect(result.state.robots[0]?.position).toEqual({ x: 2, y: 2 });
        expect(result.state.robots[0]?.status).toBe('busy');
      }
    });

    it('should execute the safe route from dispatch without searching again', () => {
      const created = dispatch(createState(), {
        type: 'CREATE_TASK',
        task: { id: 'task-1', pickupStationId: 'station-1', deliveryStationId: 'station-2' },
      });
      if (!created.success) {
        throw new Error(`Dispatch failed: ${JSON.stringify(created)}`);
      }

      const route = created.state.routes.find((item) => item.robotId === 'robot-1');
      expect(route).toBeDefined();
      expect(created.state.robots[0]?.position).toEqual({ x: 2, y: 3 });
      expect(created.state.tick).toBe(0);

      const searchSpy = vi.spyOn(routing, 'findRoute');
      const tickSpy = vi.spyOn(core, 'tick');
      const result = step(created.state);

      expect(result.success).toBe(true);
      expect(searchSpy).not.toHaveBeenCalled();
      expect(tickSpy).toHaveBeenCalledTimes(1);
      expect(tickSpy.mock.calls[0]?.[0].routes).toEqual(created.state.routes);
      if (result.success) {
        expect(result.state.tick).toBe(1);
        expect(result.state.robots[0]?.position).toEqual({ x: 2, y: 2 });
        expect(result.events.some((event) => event.type === 'TASK_ASSIGNED')).toBe(false);
        expect(result.events).toContainEqual({
          type: 'ROBOT_MOVED',
          robotId: 'robot-1',
          position: { x: 2, y: 2 },
          direction: 'UP',
        });
      }
    });

    it('should fail an unreachable queued task and continue the simulation', () => {
      const initialState = createStateWithQueuedTask();

      const state = createState({
        tasks: initialState.tasks,
        config: {
          ...initialState.config,
          maxSearchTicks: 8,
        },
        grid: {
          ...initialState.grid,
          obstacles: [
            { x: 1, y: 3 },
            { x: 3, y: 3 },
            { x: 2, y: 2 },
            { x: 2, y: 4 },
          ],
        },
      });

      const result = step(state);

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.tick).toBe(1);

        expect(result.state.tasks[0]).toEqual({
          ...initialState.tasks[0],
          status: 'failed',
          failureReason: 'NO_ROBOT_IN_COMPONENT',
        });

        expect(result.state.robots).toEqual(state.robots);
        expect(result.state.routes).toEqual([]);

        expect(result.events).toEqual([
          {
            type: 'TASK_FAILED',
            taskId: 'task-1',
            failureReason: 'NO_ROBOT_IN_COMPONENT',
          },
        ]);
      }
    });
  });

  describe('Events', () => {
    it('should return orchestrator events before core events', () => {
      const result = step(createStateWithQueuedTask());

      expect(result.success).toBe(true);
      if (result.success) {
        const eventTypes = result.events.map((event) => event.type);
        const assignedIndex = eventTypes.indexOf('TASK_ASSIGNED');
        const movedIndex = eventTypes.indexOf('ROBOT_MOVED');

        expect(assignedIndex).toBeGreaterThanOrEqual(0);
        expect(movedIndex).toBeGreaterThan(assignedIndex);
      }
    });
  });

  describe('Error handling', () => {
    it('should return an orchestrator error without executing tick', () => {
      const state = createState();
      const errors: orchestrator.OrchestratorError[] = [
        {
          command: { type: 'CANCEL_ROUTE', robotId: 'robot-1' },
          error: { code: 'INVALID_ROUTE', robotId: 'robot-1', message: 'Test orchestrator error' },
        },
      ];
      vi.spyOn(orchestrator, 'orchestrate').mockReturnValueOnce({ state, events: [], errors });
      const tickSpy = vi.spyOn(core, 'tick');
      const result = step(state);

      expect(result).toEqual({ success: false, source: 'ORCHESTRATOR', errors });
      expect(tickSpy).not.toHaveBeenCalled();
    });

    it('should propagate a core error', () => {
      const state = createState();
      const error: core.SimulationError = {
        code: 'ROBOT_COLLISION',
        robotIds: ['robot-1', 'robot-2'],
        tick: 1,
        message: 'Test core error',
      };
      vi.spyOn(core, 'tick').mockReturnValueOnce({ success: false, error });
      const result = step(state);

      expect(result).toEqual({ success: false, source: 'CORE', error });
    });
  });

  describe('Immutability and atomicity', () => {
    it('should not mutate the input state on success', () => {
      const state = createStateWithQueuedTask();
      const originalState = structuredClone(state);
      const result = step(state);

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
    });

    it('should discard intermediate changes when core fails', () => {
      const state = createStateWithQueuedTask();
      const originalState = structuredClone(state);
      const tickSpy = vi.spyOn(core, 'tick').mockReturnValueOnce({
        success: false,
        error: {
          code: 'INVALID_ROUTE',
          robotIds: ['robot-1'],
          tick: 1,
          message: 'Test core error',
        },
      });
      const result = step(state);

      expect(result.success).toBe(false);
      expect(tickSpy).toHaveBeenCalledTimes(1);
      const intermediateState = tickSpy.mock.calls[0]?.[0];
      expect(intermediateState?.tasks[0]?.status).toBe('in_progress');
      expect(state).toEqual(originalState);
      expect(state.tasks[0]?.status).toBe('queued');
      expect(result).not.toHaveProperty('state');
      expect(result).not.toHaveProperty('events');
    });
  });
});
