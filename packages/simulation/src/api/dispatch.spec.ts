import { afterEach, describe, expect, it, vi } from 'vitest';

import * as core from '../core';
import * as orchestrator from '../orchestrator';
import { createSimulationGrid } from '../test-utils/create-simulation-grid';
import { dispatch } from './dispatch';

import type { Grid } from '../contracts';
import type { SimulationState } from '../core';
import type { ApiCommand } from './types';

function createState(
  overrides: Partial<Omit<SimulationState, 'grid'>> & { grid?: Grid } = {},
): SimulationState {
  const { grid, ...stateOverrides } = overrides;

  return {
    tick: 0,
    config: {
      cargoHandlingTicks: 2,
      maxSearchTicks: 30,
    },
    grid: createSimulationGrid(
      grid ?? {
        width: 10,
        height: 10,
        obstacles: [],
        stations: [
          { id: 'station-1', serviceCells: [{ x: 5, y: 3 }] },
          { id: 'station-2', serviceCells: [{ x: 7, y: 3 }] },
        ],
      },
    ),
    robotConfigs: [
      {
        id: 'robot-1',
        name: 'Robot 1',
        initialPosition: { x: 2, y: 3 },
        initialDirection: 'RIGHT',
        homePosition: { x: 2, y: 3 },
        homeDirection: 'RIGHT',
      },
    ],
    robots: [
      {
        id: 'robot-1',
        position: { x: 2, y: 3 },
        direction: 'RIGHT',
        status: 'idle',
      },
    ],
    routes: [],
    tasks: [],
    ...stateOverrides,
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

function dispatchSuccessfully(state: SimulationState, command: ApiCommand) {
  const result = dispatch(state, command);

  if (!result.success) {
    throw new Error(`Dispatch failed: ${JSON.stringify(result)}`);
  }

  return result;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('dispatch', () => {
  describe('CREATE_TASK', () => {
    it('should immediately assign a task and plan a route for an available robot', () => {
      const state = createState({ tick: 10 });
      const result = dispatchSuccessfully(state, createTaskCommand());

      expect(result.state.tasks).toEqual([
        {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          status: 'in_progress',
          robotId: 'robot-1',
          phase: 'TO_PICKUP',
        },
      ]);
      expect(result.state.robots[0]?.status).toBe('busy');
      expect(result.state.routes).toHaveLength(1);
      expect(result.state.routes[0]).toMatchObject({
        robotId: 'robot-1',
        startTick: 10,
      });
      const steps = result.state.routes[0].steps;
      expect(steps.length).toBeGreaterThan(0);
      expect(steps[0]?.tick).toBe(11);
      expect(steps[steps.length - 1]?.position).toEqual({ x: 5, y: 3 });
      expect(result.events.slice(0, 2)).toEqual([
        { type: 'TASK_CREATED', taskId: 'task-1' },
        { type: 'TASK_ASSIGNED', taskId: 'task-1', robotId: 'robot-1' },
      ]);
    });

    it('should immediately fail a task with a statically unreachable pickup', () => {
      const initialState = createState();
      const state = createState({
        tick: 10,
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
      const original = structuredClone(state);
      const result = dispatchSuccessfully(state, createTaskCommand());

      expect(result.state.tasks).toEqual([
        {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          status: 'failed',
          failureReason: 'NO_ROBOT_IN_COMPONENT',
        },
      ]);
      expect(result.events).toEqual([
        { type: 'TASK_CREATED', taskId: 'task-1' },
        { type: 'TASK_FAILED', taskId: 'task-1', failureReason: 'NO_ROBOT_IN_COMPONENT' },
      ]);
      expect(result.state.tick).toBe(state.tick);
      expect(result.state.robots).toEqual(state.robots);
      expect(result.state.routes).toEqual([]);
      expect(state).toEqual(original);
    });

    it('should fail a connected task when the warehouse has no robots', () => {
      const state = createState({ robots: [], robotConfigs: [] });
      const result = dispatchSuccessfully(state, createTaskCommand());

      expect(result.state.tasks).toEqual([
        {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          status: 'failed',
          failureReason: 'NO_ROBOT_IN_COMPONENT',
        },
      ]);
      expect(result.state.routes).toEqual([]);
      expect(result.events).toEqual([
        { type: 'TASK_CREATED', taskId: 'task-1' },
        { type: 'TASK_FAILED', taskId: 'task-1', failureReason: 'NO_ROBOT_IN_COMPONENT' },
      ]);
    });

    it('should keep a second task queued when the only robot is busy', () => {
      const first = dispatchSuccessfully(createState(), createTaskCommand());
      const second = dispatchSuccessfully(first.state, {
        type: 'CREATE_TASK',
        task: {
          id: 'task-2',
          pickupStationId: 'station-2',
          deliveryStationId: 'station-1',
        },
      });

      expect(second.state.tasks[0]?.status).toBe('in_progress');
      expect(second.state.tasks[1]?.status).toBe('queued');
      expect(second.state.routes).toEqual(first.state.routes);
      expect(second.events).toEqual([{ type: 'TASK_CREATED', taskId: 'task-2' }]);
    });

    it('should keep a task queued when a stationary robot blocks the pickup', () => {
      const state = createState({
        grid: {
          width: 5,
          height: 1,
          obstacles: [],
          stations: [
            { id: 'station-1', serviceCells: [{ x: 4, y: 0 }] },
            { id: 'station-2', serviceCells: [{ x: 3, y: 0 }] },
          ],
        },
        robotConfigs: [],
        robots: [
          { id: 'robot-1', position: { x: 0, y: 0 }, direction: 'RIGHT', status: 'idle' },
          { id: 'robot-2', position: { x: 2, y: 0 }, direction: 'RIGHT', status: 'fault' },
        ],
      });
      const result = dispatchSuccessfully(state, createTaskCommand());

      expect(result.state.tasks[0]?.status).toBe('queued');
      expect(result.state.robots[0]?.status).toBe('idle');
      expect(result.state.routes).toEqual([]);
      expect(result.events).toEqual([{ type: 'TASK_CREATED', taskId: 'task-1' }]);
    });

    it('should propagate station validation errors from Core without orchestration', () => {
      const orchestratorSpy = vi.spyOn(orchestrator, 'orchestrate');
      const result = dispatch(createState(), {
        type: 'CREATE_TASK',
        task: {
          id: 'task-1',
          pickupStationId: 'unknown-station',
          deliveryStationId: 'station-2',
        },
      });

      expect(result).toMatchObject({
        success: false,
        source: 'CORE',
        error: {
          code: 'STATION_NOT_FOUND',
          taskId: 'task-1',
          stationId: 'unknown-station',
        },
      });
      expect(orchestratorSpy).not.toHaveBeenCalled();
    });
  });

  describe('FAULT_ROBOT', () => {
    it('should fault a robot', () => {
      const result = dispatchSuccessfully(createState(), {
        type: 'FAULT_ROBOT',
        robotId: 'robot-1',
      });

      expect(result.state.robots[0]?.status).toBe('fault');
      expect(result.events).toContainEqual({ type: 'ROBOT_FAULT', robotId: 'robot-1' });
    });

    it('should immediately cancel an unsafe route when a fault blocks the only corridor', () => {
      const state = createState({
        grid: {
          width: 6,
          height: 1,
          obstacles: [],
          stations: [
            { id: 'station-1', serviceCells: [{ x: 4, y: 0 }] },
            { id: 'station-2', serviceCells: [{ x: 0, y: 0 }] },
          ],
        },
        robotConfigs: [],
        robots: [
          { id: 'robot-1', position: { x: 0, y: 0 }, direction: 'RIGHT', status: 'busy' },
          { id: 'robot-2', position: { x: 2, y: 0 }, direction: 'RIGHT', status: 'idle' },
        ],
        tasks: [
          {
            id: 'task-1',
            pickupStationId: 'station-1',
            deliveryStationId: 'station-2',
            status: 'in_progress',
            phase: 'TO_PICKUP',
            robotId: 'robot-1',
          },
        ],
        routes: [
          {
            robotId: 'robot-1',
            startTick: 0,
            steps: [1, 2, 3, 4].map((x) => ({
              tick: x,
              action: 'FORWARD' as const,
              position: { x, y: 0 },
              direction: 'RIGHT' as const,
            })),
          },
          {
            robotId: 'robot-2',
            startTick: 0,
            steps: [3, 4, 5].map((x) => ({
              tick: x - 2,
              action: 'FORWARD' as const,
              position: { x, y: 0 },
              direction: 'RIGHT' as const,
            })),
          },
        ],
      });
      const originalState = structuredClone(state);
      const result = dispatchSuccessfully(state, { type: 'FAULT_ROBOT', robotId: 'robot-2' });

      expect(result.state.tick).toBe(state.tick);
      expect(result.state.routes).toEqual([]);
      expect(result.state.tasks).toEqual(state.tasks);
      expect(result.state.robots[0]).toMatchObject({
        position: { x: 0, y: 0 },
        status: 'waiting',
        waitingReason: 'BLOCKED',
      });
      expect(result.state.robots[1]).toMatchObject({ position: { x: 2, y: 0 }, status: 'fault' });
      expect(result.events[0]).toEqual({ type: 'ROBOT_FAULT', robotId: 'robot-2' });
      expect(result.events).toContainEqual({
        type: 'ROBOT_WAITING',
        robotId: 'robot-1',
        reason: 'BLOCKED',
      });
      expect(state).toEqual(originalState);
    });

    it('should propagate robot not found errors from Core', () => {
      const result = dispatch(createState(), { type: 'FAULT_ROBOT', robotId: 'unknown-robot' });

      expect(result).toMatchObject({
        success: false,
        source: 'CORE',
        error: { code: 'ROBOT_NOT_FOUND', robotId: 'unknown-robot' },
      });
    });
  });

  describe('RESTORE_ROBOT', () => {
    it('should restore a faulted robot when no task is queued', () => {
      const state = createState({
        robots: [{ id: 'robot-1', position: { x: 2, y: 3 }, direction: 'RIGHT', status: 'fault' }],
      });
      const result = dispatchSuccessfully(state, { type: 'RESTORE_ROBOT', robotId: 'robot-1' });

      expect(result.state.robots[0]?.status).toBe('idle');
      expect(result.events).toContainEqual({ type: 'ROBOT_RESTORED', robotId: 'robot-1' });
    });

    it('should immediately assign a queued task to a restored robot', () => {
      const state = createState({
        robots: [{ id: 'robot-1', position: { x: 2, y: 3 }, direction: 'RIGHT', status: 'fault' }],
        tasks: [
          {
            id: 'task-1',
            pickupStationId: 'station-1',
            deliveryStationId: 'station-2',
            status: 'queued',
          },
        ],
      });
      const result = dispatchSuccessfully(state, { type: 'RESTORE_ROBOT', robotId: 'robot-1' });

      expect(result.state.tick).toBe(state.tick);
      expect(result.state.robots[0]).toMatchObject({ position: { x: 2, y: 3 }, status: 'busy' });
      expect(result.state.tasks[0]).toMatchObject({
        status: 'in_progress',
        robotId: 'robot-1',
        phase: 'TO_PICKUP',
      });
      expect(result.state.routes).toHaveLength(1);
      expect(result.state.routes[0]?.robotId).toBe('robot-1');
      expect(result.events.slice(0, 2)).toEqual([
        { type: 'ROBOT_RESTORED', robotId: 'robot-1' },
        { type: 'TASK_ASSIGNED', taskId: 'task-1', robotId: 'robot-1' },
      ]);
    });

    it('should fail before restoration when both robots are outside the common sector', () => {
      const state = createState({
        grid: {
          width: 5,
          height: 1,
          obstacles: [{ x: 2, y: 0 }],
          stations: [
            { id: 'station-1', serviceCells: [{ x: 4, y: 0 }] },
            { id: 'station-2', serviceCells: [{ x: 3, y: 0 }] },
          ],
        },
        robotConfigs: [],
        robots: [
          { id: 'robot-1', position: { x: 0, y: 0 }, direction: 'RIGHT', status: 'idle' },
          { id: 'robot-2', position: { x: 1, y: 0 }, direction: 'RIGHT', status: 'fault' },
        ],
      });

      const created = dispatchSuccessfully(state, createTaskCommand());
      expect(created.state.tasks[0]).toEqual({
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        status: 'failed',
        failureReason: 'NO_ROBOT_IN_COMPONENT',
      });
      expect(created.events).toEqual([
        { type: 'TASK_CREATED', taskId: 'task-1' },
        { type: 'TASK_FAILED', taskId: 'task-1', failureReason: 'NO_ROBOT_IN_COMPONENT' },
      ]);

      const restored = dispatchSuccessfully(created.state, {
        type: 'RESTORE_ROBOT',
        robotId: 'robot-2',
      });

      expect(restored.state.tasks).toEqual(created.state.tasks);
      expect(restored.state.tick).toBe(state.tick);
      expect(restored.state.robots.every((robot) => robot.status === 'idle')).toBe(true);
      expect(restored.state.routes).toEqual([]);
      expect(restored.events).toEqual([{ type: 'ROBOT_RESTORED', robotId: 'robot-2' }]);
    });

    it('should reject restoring a robot that is not faulted', () => {
      const result = dispatch(createState(), { type: 'RESTORE_ROBOT', robotId: 'robot-1' });

      expect(result).toMatchObject({
        success: false,
        source: 'CORE',
        error: { code: 'INVALID_ROBOT_STATE' },
      });
    });
  });

  describe('Simulation time', () => {
    it('should not advance time, move or turn robots inside dispatch', () => {
      const state = createState({ tick: 10 });
      const tickSpy = vi.spyOn(core, 'tick');
      const result = dispatchSuccessfully(state, createTaskCommand());

      expect(result.state.tick).toBe(state.tick);
      expect(result.state.robots[0]?.position).toEqual(state.robots[0]?.position);
      expect(result.state.robots[0]?.direction).toBe(state.robots[0]?.direction);
      expect(
        result.events.some(
          (event) => event.type === 'ROBOT_MOVED' || event.type === 'ROBOT_TURNED',
        ),
      ).toBe(false);
      expect(tickSpy).not.toHaveBeenCalled();
    });
  });

  describe('Immutability and atomicity', () => {
    it('should not mutate the input state or command', () => {
      const state = createState();
      const command = createTaskCommand();
      const originalState = structuredClone(state);
      const originalCommand = structuredClone(command);

      dispatchSuccessfully(state, command);

      expect(state).toEqual(originalState);
      expect(command).toEqual(originalCommand);
    });

    it('should not mutate the input state when a command fails', () => {
      const state = createState();
      const originalState = structuredClone(state);
      const result = dispatch(state, { type: 'FAULT_ROBOT', robotId: 'unknown-robot' });

      expect(result.success).toBe(false);
      expect(state).toEqual(originalState);
      expect(result).not.toHaveProperty('state');
      expect(result).not.toHaveProperty('events');
    });

    it('should discard intermediate state and events when orchestration fails', () => {
      const state = createState();
      const command = createTaskCommand();
      const originalState = structuredClone(state);
      const originalCommand = structuredClone(command);
      const errors: orchestrator.OrchestratorError[] = [
        {
          command: { type: 'CANCEL_ROUTE', robotId: 'robot-1' },
          error: { code: 'INVALID_ROUTE', robotId: 'robot-1', message: 'Test orchestrator error' },
        },
      ];
      const orchestratorSpy = vi
        .spyOn(orchestrator, 'orchestrate')
        .mockImplementationOnce((intermediateState) => ({
          state: intermediateState,
          events: [],
          errors,
        }));
      const result = dispatch(state, command);

      expect(orchestratorSpy).toHaveBeenCalledTimes(1);
      expect(orchestratorSpy.mock.calls[0]?.[0].tasks[0]).toMatchObject({
        id: 'task-1',
        status: 'queued',
      });
      expect(result).toEqual({ success: false, source: 'ORCHESTRATOR', errors });
      expect(state).toEqual(originalState);
      expect(command).toEqual(originalCommand);
    });
  });
});
