import { describe, it, expect } from 'vitest';

import { applyCommand } from './commands';
import { createSimulationGrid } from '../test-utils/create-simulation-grid';

import type { SimulationState } from './types';
import type {
  Grid,
  RobotState,
  RobotRoute,
  RouteStep,
  Task,
  RobotWaitingReason,
} from '../contracts';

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
    ),
    robotConfigs: [],
    robots: [],
    routes: [],
    tasks: [],
    ...stateOverrides,
  };
}

function createRobot(
  overrides: Partial<Pick<RobotState, 'id' | 'position' | 'direction'>> &
    (
      | {
          status?: 'idle' | 'busy' | 'fault';
          waitingReason?: never;
        }
      | {
          status: 'waiting';
          waitingReason: RobotWaitingReason;
        }
    ) = {},
): RobotState {
  const base = {
    id: 'robot-1',
    position: { x: 2, y: 3 },
    direction: 'UP' as const,
    ...overrides,
  };

  if (overrides.status === 'waiting') {
    return {
      ...base,
      status: 'waiting',
      waitingReason: overrides.waitingReason,
    };
  }

  return {
    ...base,
    status: overrides.status ?? 'idle',
    waitingReason: undefined,
  };
}

function createRoute(robotId: string, steps: readonly RouteStep[], startTick = 0): RobotRoute {
  return {
    robotId,
    startTick,
    steps,
  };
}

function createTask(
  overrides: Partial<Pick<Task, 'id' | 'pickupStationId' | 'deliveryStationId'>> = {},
): Extract<Task, { status: 'queued' }> {
  return {
    id: 'task-1',
    pickupStationId: 'station-1',
    deliveryStationId: 'station-2',
    status: 'queued',
    ...overrides,
  };
}

describe('applyCommand', () => {
  describe('CREATE_TASK', () => {
    it('should create a new task', () => {
      const state = createState();
      const task = createTask();

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.tasks).toEqual([task]);

        expect(result.events).toEqual([
          {
            type: 'TASK_CREATED',
            taskId: task.id,
          },
        ]);
      }

      expect(state.tasks).toEqual([]);
    });

    it('should preserve existing tasks', () => {
      const existingTask = createTask();

      const newTask = createTask({
        id: 'task-2',
      });

      const state = createState({
        tasks: [existingTask],
      });

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task: newTask,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.tasks).toEqual([existingTask, newTask]);
      }
    });

    it('should reject a duplicate task ID', () => {
      const task = createTask();

      const state = createState({
        tasks: [task],
      });

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('TASK_ALREADY_EXISTS');

        expect(result.error.taskId).toBe(task.id);
      }
    });

    it('should initialize a new task as queued', () => {
      const task: Task = {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        status: 'in_progress',
        phase: 'TO_PICKUP',
        robotId: 'robot-1',
      };

      const state = createState();

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.tasks[0]).toEqual({
          id: task.id,
          pickupStationId: task.pickupStationId,
          deliveryStationId: task.deliveryStationId,
          status: 'queued',
        });
      }
    });
    it('should reject a task with a nonexistent pickup station', () => {
      const state = createState();

      const task = createTask({
        pickupStationId: 'unknown-station',
      });

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('STATION_NOT_FOUND');
        expect(result.error.taskId).toBe(task.id);
        expect(result.error.stationId).toBe(task.pickupStationId);
      }
    });

    it('should reject a task with a nonexistent delivery station', () => {
      const state = createState();

      const task = createTask({
        deliveryStationId: 'unknown-station',
      });

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('STATION_NOT_FOUND');
        expect(result.error.taskId).toBe(task.id);
        expect(result.error.stationId).toBe(task.deliveryStationId);
      }
    });

    it('should reject a task with identical pickup and delivery stations', () => {
      const state = createState();

      const task = createTask({
        pickupStationId: 'station-1',
        deliveryStationId: 'station-1',
      });

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_TASK_STATIONS');
        expect(result.error.taskId).toBe(task.id);
        expect(result.error.stationId).toBe(task.pickupStationId);
      }
    });

    it('should reject a task when the grid has no stations', () => {
      const state = createState({
        grid: {
          width: 20,
          height: 20,
          obstacles: [],
          stations: [],
        },
      });

      const task = createTask();

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('STATION_NOT_FOUND');
        expect(result.error.taskId).toBe(task.id);
        expect(result.error.stationId).toBe(task.pickupStationId);
      }
    });

    it('should not mutate state when task station validation fails', () => {
      const state = createState({
        tasks: [createTask()],
      });

      const originalState = structuredClone(state);

      const task = createTask({
        id: 'task-2',
        deliveryStationId: 'unknown-station',
      });

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task,
      });

      expect(result.success).toBe(false);
      expect(state).toEqual(originalState);
    });
  });

  describe('SET_ROUTE', () => {
    it('should assign a valid route to a robot', () => {
      const robot = createRobot();

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toEqual([route]);
        expect(result.state.robots).toEqual([robot]);
        expect(result.state.tick).toBe(0);
        expect(result.events).toEqual([]);
      }

      expect(state.routes).toEqual([]);
    });

    it('should accept a route starting at the current tick', () => {
      const robot = createRobot();

      const route = createRoute(
        robot.id,
        [
          {
            tick: 6,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ],
        5,
      );

      const state = createState({
        tick: 5,
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toEqual([route]);
        expect(result.state.tick).toBe(5);
      }
    });

    it('should replace an existing route', () => {
      const robot = createRobot();

      const oldRoute = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const newRoute = createRoute(robot.id, [
        {
          tick: 1,
          action: 'TURN_RIGHT',
          position: robot.position,
          direction: 'RIGHT',
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [oldRoute],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: newRoute,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toEqual([newRoute]);
      }

      expect(state.routes).toEqual([oldRoute]);
    });

    it('should preserve routes of other robots', () => {
      const robotA = createRobot({
        id: 'robot-a',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 10, y: 10 },
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 10, y: 9 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeB],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: routeA,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toHaveLength(2);
        expect(result.state.routes).toContainEqual(routeA);
        expect(result.state.routes).toContainEqual(routeB);
      }
    });

    it('should reject a route for an unknown robot', () => {
      const state = createState();

      const route = createRoute('unknown-robot', [
        {
          tick: 1,
          action: 'WAIT',
          position: { x: 2, y: 3 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('ROBOT_NOT_FOUND');
        expect(result.error.robotId).toBe('unknown-robot');
      }
    });

    it('should reject a route for a faulty robot', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const state = createState({
        robots: [robot],
      });

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'WAIT',
          position: robot.position,
          direction: robot.direction,
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROBOT_STATE');
        expect(result.error.robotId).toBe(robot.id);
      }
    });
    it.each(['LOADING', 'UNLOADING'] as const)(
      'should reject a route for a robot in %s phase',
      (phase) => {
        const robot = createRobot({
          status: 'busy',
        });

        const task: Task = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          robotId: robot.id,
          status: 'in_progress',
          phase,
          remainingHandlingTicks: 2,
        };

        const state = createState({
          robots: [robot],
          tasks: [task],
        });

        const route = createRoute(robot.id, [
          {
            tick: 1,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ]);

        const originalState = structuredClone(state);

        const result = applyCommand(state, {
          type: 'SET_ROUTE',
          route,
        });

        expect(result).toMatchObject({
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
          },
        });

        expect(state).toEqual(originalState);
      },
    );

    it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
      'should allow route replacement for a robot in %s phase',
      (phase) => {
        const robot = createRobot({
          status: 'busy',
        });

        const task: Task = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          robotId: robot.id,
          status: 'in_progress',
          phase,
        };

        const oldRoute = createRoute(robot.id, [
          {
            tick: 1,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ]);

        const newRoute = createRoute(robot.id, [
          {
            tick: 1,
            action: 'TURN_RIGHT',
            position: robot.position,
            direction: 'RIGHT',
          },
        ]);

        const state = createState({
          robots: [robot],
          tasks: [task],
          routes: [oldRoute],
        });

        const result = applyCommand(state, {
          type: 'SET_ROUTE',
          route: newRoute,
        });

        expect(result.success).toBe(true);

        if (result.success) {
          expect(result.state.routes).toEqual([newRoute]);
          expect(result.state.tasks).toEqual([task]);
          expect(result.state.robots).toEqual([robot]);
          expect(result.events).toEqual([]);
        }

        expect(state.routes).toEqual([oldRoute]);
      },
    );

    it('should allow setting a route while another robot is handling cargo', () => {
      const movingRobot = createRobot({
        id: 'robot-1',
      });

      const loadingRobot = createRobot({
        id: 'robot-2',
        status: 'busy',
        position: { x: 10, y: 10 },
      });

      const task: Task = {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: loadingRobot.id,
        status: 'in_progress',
        phase: 'LOADING',
        remainingHandlingTicks: 2,
      };

      const state = createState({
        robots: [movingRobot, loadingRobot],
        tasks: [task],
      });

      const route = createRoute(movingRobot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toEqual([route]);
        expect(result.state.tasks).toEqual([task]);
        expect(result.state.robots).toEqual([movingRobot, loadingRobot]);
        expect(result.events).toEqual([]);
      }
    });
    // Robot status transitions

    it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
      'should switch a waiting robot to busy in %s phase',
      (phase) => {
        const robot = createRobot({
          status: 'waiting',
          waitingReason: 'WAITING_FOR_PATH',
        });

        const otherRobot = createRobot({
          id: 'robot-2',
          position: { x: 10, y: 10 },
          status: 'waiting',
          waitingReason: 'BLOCKED',
        });

        const task: Task = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          robotId: robot.id,
          status: 'in_progress',
          phase,
        };

        const route = createRoute(robot.id, [
          {
            tick: 1,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ]);

        const state = createState({
          robots: [robot, otherRobot],
          tasks: [task],
        });

        const originalState = structuredClone(state);

        const result = applyCommand(state, {
          type: 'SET_ROUTE',
          route,
        });

        if (!result.success) {
          throw new Error(result.error.message);
        }

        expect(result.state.robots[0]).toEqual({
          ...robot,
          status: 'busy',
          waitingReason: undefined,
        });

        expect(result.state.robots[1]).toEqual(otherRobot);
        expect(result.state.tasks).toEqual([task]);
        expect(result.state.routes).toEqual([route]);
        expect(result.state.tick).toBe(state.tick);
        expect(result.events).toEqual([]);

        expect(state).toEqual(originalState);
      },
    );

    it('should switch a waiting robot without an active task to idle', () => {
      const robot = createRobot({
        status: 'waiting',
        waitingReason: 'BLOCKED',
      });

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots[0]).toEqual({
        ...robot,
        status: 'idle',
        waitingReason: undefined,
      });

      expect(result.state.tasks).toEqual([]);
      expect(result.state.routes).toEqual([route]);
      expect(result.events).toEqual([]);

      expect(state).toEqual(originalState);
    });

    it('should keep a robot with a completed task idle', () => {
      const robot = createRobot();

      const task: Task = {
        ...createTask(),
        status: 'completed',
        robotId: robot.id,
      };

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
        tasks: [task],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots[0]).toEqual({
        ...robot,
        status: 'idle',
        waitingReason: undefined,
      });

      expect(result.state.tasks).toEqual([task]);
      expect(result.state.routes).toEqual([route]);
      expect(result.events).toEqual([]);
    });

    it('should preserve waiting status when route assignment fails', () => {
      const robot = createRobot({
        status: 'waiting',
        waitingReason: 'WAITING_FOR_PATH',
      });

      const task: Task = {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: robot.id,
        status: 'in_progress',
        phase: 'TO_PICKUP',
      };

      const state = createState({
        robots: [robot],
        tasks: [task],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: createRoute(robot.id, []),
      });

      expect(result).toMatchObject({
        success: false,
        error: {
          code: 'INVALID_ROUTE',
          robotId: robot.id,
        },
      });

      expect(state.robots[0].status).toBe('waiting');
      expect(state.robots[0].waitingReason).toBe('WAITING_FOR_PATH');
      expect(state.tasks).toEqual([task]);
      expect(state.routes).toEqual([]);

      expect(state).toEqual(originalState);
    });
    it('should reject a route starting in the past', () => {
      const robot = createRobot();

      const state = createState({
        tick: 5,
        robots: [robot],
      });

      const route = createRoute(
        robot.id,
        [
          {
            tick: 4,
            action: 'WAIT',
            position: robot.position,
            direction: robot.direction,
          },
        ],
        3,
      );

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject a route starting in the future', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const route = createRoute(
        robot.id,
        [
          {
            tick: 3,
            action: 'WAIT',
            position: robot.position,
            direction: robot.direction,
          },
        ],
        2,
      );

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject an empty route', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: createRoute(robot.id, []),
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject an invalid first step tick', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const route = createRoute(robot.id, [
        {
          tick: 2,
          action: 'WAIT',
          position: robot.position,
          direction: robot.direction,
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject non-consecutive route ticks', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
        {
          tick: 3,
          action: 'FORWARD',
          position: { x: 2, y: 1 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject invalid route actions', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 0 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject a route outside the grid', () => {
      const robot = createRobot({
        position: { x: 0, y: 0 },
      });

      const state = createState({
        robots: [robot],
      });

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 0, y: -1 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject a route through an obstacle', () => {
      const robot = createRobot();

      const state = createState({
        grid: {
          width: 20,
          height: 20,
          obstacles: [{ x: 2, y: 2 }],
          stations: [],
        },
        robots: [robot],
      });

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject a collision at the current tick', () => {
      const robotA = createRobot({
        id: 'robot-a',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: robotA.position,
      });

      const state = createState({
        robots: [robotA, robotB],
      });

      const route = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
        expect(result.error.message).toContain('collision at current tick');
      }
    });

    it('should reject a route into a stationary robot', () => {
      const robotA = createRobot({
        id: 'robot-a',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 2, y: 2 },
      });

      const state = createState({
        robots: [robotA, robotB],
      });

      const route = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: robotB.position,
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject a route into a faulty robot', () => {
      const robotA = createRobot({
        id: 'robot-a',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 2, y: 2 },
        status: 'fault',
      });

      const state = createState({
        robots: [robotA, robotB],
      });

      const route = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: robotB.position,
          direction: 'UP',
        },
      ]);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should reject a future cell collision', () => {
      const robotA = createRobot({
        id: 'robot-a',
        position: { x: 0, y: 2 },
        direction: 'RIGHT',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 4, y: 2 },
        direction: 'LEFT',
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 1, y: 2 },
          direction: 'RIGHT',
        },
        {
          tick: 2,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'RIGHT',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 3, y: 2 },
          direction: 'LEFT',
        },
        {
          tick: 2,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'LEFT',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeB],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: routeA,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
        expect(result.error.message).toContain('tick 2');
      }
    });

    it('should reject an edge swap conflict', () => {
      const robotA = createRobot({
        id: 'robot-a',
        position: { x: 1, y: 2 },
        direction: 'RIGHT',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 2, y: 2 },
        direction: 'LEFT',
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: robotB.position,
          direction: 'RIGHT',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: robotA.position,
          direction: 'LEFT',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeB],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: routeA,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });

    it('should allow movement into a vacated cell', () => {
      const robotA = createRobot({
        id: 'robot-a',
        position: { x: 1, y: 2 },
        direction: 'RIGHT',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 2, y: 2 },
        direction: 'RIGHT',
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'RIGHT',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 3, y: 2 },
          direction: 'RIGHT',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeB],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: routeA,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toHaveLength(2);
      }
    });

    it('should reject a collision after the new route ends', () => {
      const robotA = createRobot({
        id: 'robot-a',
        position: { x: 1, y: 2 },
        direction: 'RIGHT',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 4, y: 2 },
        direction: 'LEFT',
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'RIGHT',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 3, y: 2 },
          direction: 'LEFT',
        },
        {
          tick: 2,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'LEFT',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeB],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: routeA,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');

        expect(result.error.message).toContain('collision after route ends');
      }
    });

    it('should reject a collision after another route ends', () => {
      const robotA = createRobot({
        id: 'robot-a',
        position: { x: 0, y: 2 },
        direction: 'RIGHT',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 3, y: 2 },
        direction: 'LEFT',
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 1, y: 2 },
          direction: 'RIGHT',
        },
        {
          tick: 2,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'RIGHT',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'LEFT',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeB],
      });

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: routeA,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROUTE');
      }
    });
  });
  describe('CANCEL_ROUTE', () => {
    it('should cancel an existing route', () => {
      const robot = createRobot();

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [route],
      });

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: robot.id,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.routes).toEqual([]);
    });

    it('should emit ROUTE_CANCELLED event', () => {
      const robot = createRobot();

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [route],
      });

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: robot.id,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.events).toEqual([
        {
          type: 'ROUTE_CANCELLED',
          robotId: robot.id,
        },
      ]);
    });

    it('should preserve idle robot state when cancelling a home route', () => {
      const robot = createRobot({
        status: 'idle',
      });

      const route = createRoute(
        robot.id,
        [
          {
            tick: 6,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ],
        5,
      );

      const state = createState({
        tick: 5,
        robots: [robot],
        routes: [route],
      });

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: robot.id,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots).toEqual([robot]);
      expect(result.state.routes).toEqual([]);
      expect(result.state.tasks).toEqual([]);
      expect(result.state.tick).toBe(5);
    });

    it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
      'should preserve robot state and active task in %s phase',
      (phase) => {
        const robot = createRobot({
          status: 'busy',
        });

        const task: Task = {
          ...createTask(),
          robotId: robot.id,
          status: 'in_progress',
          phase,
        };

        const route = createRoute(robot.id, [
          {
            tick: 1,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ]);

        const state = createState({
          robots: [robot],
          routes: [route],
          tasks: [task],
        });

        const result = applyCommand(state, {
          type: 'CANCEL_ROUTE',
          robotId: robot.id,
        });

        if (!result.success) {
          throw new Error(result.error.message);
        }

        expect(result.state.robots).toEqual([robot]);
        expect(result.state.tasks).toEqual([task]);
        expect(result.state.routes).toEqual([]);
        expect(result.state.tick).toBe(state.tick);
      },
    );

    it('should preserve other robots and their routes', () => {
      const robotA = createRobot({
        id: 'robot-a',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 10, y: 10 },
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 10, y: 9 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeA, routeB],
      });

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: robotA.id,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots).toEqual([robotA, robotB]);
      expect(result.state.routes).toEqual([routeB]);

      expect(result.events).toEqual([
        {
          type: 'ROUTE_CANCELLED',
          robotId: robotA.id,
        },
      ]);
    });

    it('should succeed without changes when the robot has no route', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: robot.id,
      });

      expect(result).toEqual({
        success: true,
        state,
        events: [],
      });

      if (result.success) {
        expect(result.state).toBe(state);
      }
    });

    it('should reject an unknown robot', () => {
      const state = createState();

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: 'unknown-robot',
      });

      expect(result).toMatchObject({
        success: false,
        error: {
          code: 'ROBOT_NOT_FOUND',
          robotId: 'unknown-robot',
        },
      });

      expect(state).toEqual(originalState);
    });

    it('should not mutate the original state when cancelling a route', () => {
      const robot = createRobot();

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [route],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'CANCEL_ROUTE',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
    });
  });
  describe('SET_ROBOT_WAITING', () => {
    it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
      'should stop a robot in %s phase without cancelling its task',
      (phase) => {
        const robot = createRobot({
          status: 'busy',
        });

        const task: Task = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          robotId: robot.id,
          status: 'in_progress',
          phase,
        };

        const route = createRoute(
          robot.id,
          [
            {
              tick: 6,
              action: 'FORWARD',
              position: { x: 2, y: 2 },
              direction: 'UP',
            },
          ],
          5,
        );

        const state = createState({
          tick: 5,
          robots: [robot],
          tasks: [task],
          routes: [route],
        });

        const originalState = structuredClone(state);

        const result = applyCommand(state, {
          type: 'SET_ROBOT_WAITING',
          robotId: robot.id,
          reason: 'BLOCKED',
        });

        if (!result.success) {
          throw new Error(result.error.message);
        }

        expect(result.state.robots[0]).toEqual({
          ...robot,
          status: 'waiting',
          waitingReason: 'BLOCKED',
        });

        expect(result.state.routes).toEqual([]);
        expect(result.state.tasks).toEqual([task]);
        expect(result.state.tick).toBe(5);

        expect(result.events).toEqual([
          {
            type: 'ROBOT_WAITING',
            robotId: robot.id,
            reason: 'BLOCKED',
          },
        ]);

        expect(state).toEqual(originalState);
      },
    );

    it('should stop an idle robot returning home', () => {
      const robot = createRobot();

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [route],
      });

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: robot.id,
        reason: 'BLOCKED',
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots[0]).toEqual({
        ...robot,
        status: 'waiting',
        waitingReason: 'BLOCKED',
      });

      expect(result.state.routes).toEqual([]);
      expect(result.state.tasks).toEqual([]);

      expect(result.events).toEqual([
        {
          type: 'ROBOT_WAITING',
          robotId: robot.id,
          reason: 'BLOCKED',
        },
      ]);
    });

    it('should allow waiting when no route has been assigned', () => {
      const robot = createRobot({
        status: 'busy',
      });

      const task: Task = {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: robot.id,
        status: 'in_progress',
        phase: 'TO_PICKUP',
      };

      const state = createState({
        robots: [robot],
        tasks: [task],
      });

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: robot.id,
        reason: 'WAITING_FOR_PATH',
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots[0]).toEqual({
        ...robot,
        status: 'waiting',
        waitingReason: 'WAITING_FOR_PATH',
      });

      expect(result.state.routes).toEqual([]);
      expect(result.state.tasks).toEqual([task]);

      expect(result.events).toEqual([
        {
          type: 'ROBOT_WAITING',
          robotId: robot.id,
          reason: 'WAITING_FOR_PATH',
        },
      ]);
    });

    it('should update the waiting reason of a waiting robot', () => {
      const robot = createRobot({
        status: 'waiting',
        waitingReason: 'BLOCKED',
      });

      const state = createState({
        robots: [robot],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: robot.id,
        reason: 'WAITING_FOR_PATH',
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots[0]).toEqual({
        ...robot,
        status: 'waiting',
        waitingReason: 'WAITING_FOR_PATH',
      });

      expect(result.events).toEqual([
        {
          type: 'ROBOT_WAITING',
          robotId: robot.id,
          reason: 'WAITING_FOR_PATH',
        },
      ]);

      expect(state).toEqual(originalState);
    });

    it('should reject an unknown robot', () => {
      const state = createState();

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: 'unknown-robot',
        reason: 'BLOCKED',
      });

      expect(result).toMatchObject({
        success: false,
        error: {
          code: 'ROBOT_NOT_FOUND',
          robotId: 'unknown-robot',
        },
      });

      expect(state).toEqual(originalState);
    });

    it('should reject a faulty robot', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const state = createState({
        robots: [robot],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: robot.id,
        reason: 'BLOCKED',
      });

      expect(result).toMatchObject({
        success: false,
        error: {
          code: 'INVALID_ROBOT_STATE',
          robotId: robot.id,
        },
      });

      expect(state).toEqual(originalState);
    });

    it.each(['LOADING', 'UNLOADING'] as const)('should reject a robot in %s phase', (phase) => {
      const robot = createRobot({
        status: 'busy',
      });

      const task: Task = {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: robot.id,
        status: 'in_progress',
        phase,
        remainingHandlingTicks: 2,
      };

      const state = createState({
        robots: [robot],
        tasks: [task],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: robot.id,
        reason: 'BLOCKED',
      });

      expect(result).toMatchObject({
        success: false,
        error: {
          code: 'INVALID_ROBOT_STATE',
          robotId: robot.id,
        },
      });

      expect(state).toEqual(originalState);
    });

    it('should preserve other robots, routes and tasks', () => {
      const robotA = createRobot({
        id: 'robot-a',
        status: 'busy',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 10, y: 10 },
        status: 'busy',
      });

      const taskA: Task = {
        id: 'task-a',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: robotA.id,
        status: 'in_progress',
        phase: 'TO_PICKUP',
      };

      const taskB: Task = {
        id: 'task-b',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: robotB.id,
        status: 'in_progress',
        phase: 'TO_DELIVERY',
      };

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 10, y: 9 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeA, routeB],
        tasks: [taskA, taskB],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROBOT_WAITING',
        robotId: robotA.id,
        reason: 'BLOCKED',
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state.robots).toEqual([
        {
          ...robotA,
          status: 'waiting',
          waitingReason: 'BLOCKED',
        },
        robotB,
      ]);

      expect(result.state.routes).toEqual([routeB]);
      expect(result.state.tasks).toEqual([taskA, taskB]);
      expect(result.state.tick).toBe(state.tick);

      expect(result.events).toEqual([
        {
          type: 'ROBOT_WAITING',
          robotId: robotA.id,
          reason: 'BLOCKED',
        },
      ]);

      expect(state).toEqual(originalState);
    });
  });
  describe('FAULT_ROBOT', () => {
    it('should set robot status to fault', () => {
      const robot = createRobot({
        status: 'busy',
      });

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[0].status).toBe('fault');

        expect(result.state.robots[0].position).toEqual(robot.position);

        expect(result.state.robots[0].direction).toBe(robot.direction);

        expect(result.events).toEqual([
          {
            type: 'ROBOT_FAULT',
            robotId: robot.id,
          },
        ]);
      }
    });

    it('should clear the waiting reason', () => {
      const robot = createRobot({
        status: 'waiting',
        waitingReason: 'BLOCKED',
      });

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[0].waitingReason).toBeUndefined();
      }
    });

    it('should remove the route of a faulty robot', () => {
      const robot = createRobot();

      const route = createRoute(robot.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 2, y: 2 },
          direction: 'UP',
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [route],
      });

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toEqual([]);
      }
    });

    it('should preserve other robots and their routes', () => {
      const robotA = createRobot({
        id: 'robot-a',
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 10, y: 10 },
      });

      const routeA = createRoute(robotA.id, [
        {
          tick: 1,
          action: 'WAIT',
          position: robotA.position,
          direction: robotA.direction,
        },
      ]);

      const routeB = createRoute(robotB.id, [
        {
          tick: 1,
          action: 'WAIT',
          position: robotB.position,
          direction: robotB.direction,
        },
      ]);

      const state = createState({
        robots: [robotA, robotB],
        routes: [routeA, routeB],
      });

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: robotA.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[1]).toEqual(robotB);
        expect(result.state.routes).toEqual([routeB]);
      }
    });

    it('should reject an unknown robot', () => {
      const state = createState();

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: 'unknown-robot',
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('ROBOT_NOT_FOUND');
        expect(result.error.robotId).toBe('unknown-robot');
      }
    });

    it('should reject a robot already in fault state', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('INVALID_ROBOT_STATE');
      }
    });
    it.each(['TO_PICKUP', 'LOADING', 'TO_DELIVERY', 'UNLOADING'] as const)(
      'should correctly handle the task queue on fault during %s',
      (phase) => {
        const robot = createRobot({
          status: 'busy',
        });

        const taskBase = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
        };

        const activeTask: Task =
          phase === 'LOADING' || phase === 'UNLOADING'
            ? {
                ...taskBase,
                robotId: robot.id,
                status: 'in_progress',
                phase,
                remainingHandlingTicks: 1,
              }
            : {
                ...taskBase,
                robotId: robot.id,
                status: 'in_progress',
                phase,
              };

        const queuedTaskA: Task = {
          ...taskBase,
          id: 'task-2',
          status: 'queued',
        };

        const queuedTaskB: Task = {
          ...taskBase,
          id: 'task-3',
          status: 'queued',
        };

        const state = createState({
          robots: [robot],
          tasks: [activeTask, queuedTaskA, queuedTaskB],
        });

        const originalState = structuredClone(state);

        const result = applyCommand(state, {
          type: 'FAULT_ROBOT',
          robotId: robot.id,
        });

        if (!result.success) {
          throw new Error(result.error.message);
        }

        expect(result.state.robots[0].status).toBe('fault');
        expect(result.state.robots[0].position).toEqual(robot.position);
        expect(result.state.tick).toBe(state.tick);

        if (phase === 'TO_PICKUP' || phase === 'LOADING') {
          expect(result.state.tasks).toEqual([
            queuedTaskA,
            queuedTaskB,
            {
              ...taskBase,
              status: 'queued',
            },
          ]);

          const requeuedTask = result.state.tasks[2];

          expect(requeuedTask).not.toHaveProperty('robotId');
          expect(requeuedTask).not.toHaveProperty('phase');
          expect(requeuedTask).not.toHaveProperty('remainingHandlingTicks');

          expect(result.events).toEqual([
            {
              type: 'ROBOT_FAULT',
              robotId: robot.id,
            },
            {
              type: 'TASK_REQUEUED',
              taskId: activeTask.id,
              robotId: robot.id,
            },
          ]);
        } else {
          expect(result.state.tasks).toEqual([activeTask, queuedTaskA, queuedTaskB]);

          expect(result.events).toEqual([
            {
              type: 'ROBOT_FAULT',
              robotId: robot.id,
            },
          ]);
        }

        expect(state).toEqual(originalState);
      },
    );
  });

  describe('RESTORE_ROBOT', () => {
    it('should restore a faulty robot to idle', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'RESTORE_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[0].status).toBe('idle');

        expect(result.state.robots[0].position).toEqual(robot.position);

        expect(result.state.robots[0].direction).toBe(robot.direction);

        expect(result.state.robots[0].waitingReason).toBeUndefined();

        expect(result.events).toEqual([
          {
            type: 'ROBOT_RESTORED',
            robotId: robot.id,
          },
        ]);
      }
    });

    it('should not create a route for a restored robot', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const state = createState({
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'RESTORE_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.routes).toEqual([]);
      }
    });

    it('should reject an unknown robot', () => {
      const state = createState();

      const result = applyCommand(state, {
        type: 'RESTORE_ROBOT',
        robotId: 'unknown-robot',
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.code).toBe('ROBOT_NOT_FOUND');
        expect(result.error.robotId).toBe('unknown-robot');
      }
    });

    it.each(['idle', 'busy', 'waiting'] as const)(
      'should reject restoration of a robot in %s state',
      (status) => {
        const robot =
          status === 'waiting'
            ? createRobot({ status, waitingReason: 'BLOCKED' })
            : createRobot({ status });

        const state = createState({
          robots: [robot],
        });

        const result = applyCommand(state, {
          type: 'RESTORE_ROBOT',
          robotId: robot.id,
        });

        expect(result.success).toBe(false);

        if (!result.success) {
          expect(result.error.code).toBe('INVALID_ROBOT_STATE');
        }
      },
    );
    it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
      'should restore a robot in %s phase to waiting',
      (phase) => {
        const robot = createRobot({
          status: 'fault',
        });

        const task: Task = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          robotId: robot.id,
          status: 'in_progress',
          phase,
        };

        const state = createState({
          robots: [robot],
          tasks: [task],
        });

        const originalState = structuredClone(state);

        const result = applyCommand(state, {
          type: 'RESTORE_ROBOT',
          robotId: robot.id,
        });

        expect(result.success).toBe(true);

        if (result.success) {
          expect(result.state.robots[0]).toEqual({
            ...robot,
            status: 'waiting',
            waitingReason: 'WAITING_FOR_PATH',
          });

          expect(result.state.tasks).toEqual([task]);
          expect(result.state.routes).toEqual([]);
          expect(result.state.tick).toBe(state.tick);

          expect(result.events).toEqual([
            {
              type: 'ROBOT_RESTORED',
              robotId: robot.id,
            },
          ]);
        }

        expect(state).toEqual(originalState);
      },
    );

    it.each(['LOADING', 'UNLOADING'] as const)(
      'should restore a robot in %s phase to busy',
      (phase) => {
        const robot = createRobot({
          status: 'fault',
        });

        const task: Task = {
          id: 'task-1',
          pickupStationId: 'station-1',
          deliveryStationId: 'station-2',
          robotId: robot.id,
          status: 'in_progress',
          phase,
          remainingHandlingTicks: 1,
        };

        const state = createState({
          robots: [robot],
          tasks: [task],
        });

        const originalState = structuredClone(state);

        const result = applyCommand(state, {
          type: 'RESTORE_ROBOT',
          robotId: robot.id,
        });

        expect(result.success).toBe(true);

        if (result.success) {
          expect(result.state.robots[0]).toEqual({
            ...robot,
            status: 'busy',
            waitingReason: undefined,
          });

          expect(result.state.tasks).toEqual([task]);
          expect(result.state.tasks[0].remainingHandlingTicks).toBe(1);
          expect(result.state.routes).toEqual([]);
          expect(result.state.tick).toBe(state.tick);

          expect(result.events).toEqual([
            {
              type: 'ROBOT_RESTORED',
              robotId: robot.id,
            },
          ]);
        }

        expect(state).toEqual(originalState);
      },
    );

    it('should restore a robot with a completed task to idle', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const task: Task = {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
        robotId: robot.id,
        status: 'completed',
      };

      const state = createState({
        robots: [robot],
        tasks: [task],
      });

      const result = applyCommand(state, {
        type: 'RESTORE_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);

      if (result.success) {
        expect(result.state.robots[0]).toEqual({
          ...robot,
          status: 'idle',
          waitingReason: undefined,
        });

        expect(result.state.tasks).toEqual([task]);
        expect(result.state.routes).toEqual([]);
      }
    });
  });

  describe('Immutability', () => {
    it('should not mutate state when creating a task', () => {
      const state = createState();
      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'CREATE_TASK',
        task: createTask(),
      });

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
    });

    it('should not mutate state when setting a route', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: createRoute(robot.id, [
          {
            tick: 1,
            action: 'FORWARD',
            position: { x: 2, y: 2 },
            direction: 'UP',
          },
        ]),
      });

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
    });

    it('should not mutate state when faulting a robot', () => {
      const robot = createRobot();

      const state = createState({
        robots: [robot],
        routes: [
          createRoute(robot.id, [
            {
              tick: 1,
              action: 'WAIT',
              position: robot.position,
              direction: robot.direction,
            },
          ]),
        ],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'FAULT_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
    });

    it('should not mutate state when restoring a robot', () => {
      const robot = createRobot({
        status: 'fault',
      });

      const state = createState({
        robots: [robot],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'RESTORE_ROBOT',
        robotId: robot.id,
      });

      expect(result.success).toBe(true);
      expect(state).toEqual(originalState);
    });

    it('should not mutate state when a command fails', () => {
      const robot = createRobot();

      const existingRoute = createRoute(robot.id, [
        {
          tick: 1,
          action: 'WAIT',
          position: robot.position,
          direction: robot.direction,
        },
      ]);

      const state = createState({
        robots: [robot],
        routes: [existingRoute],
      });

      const originalState = structuredClone(state);

      const result = applyCommand(state, {
        type: 'SET_ROUTE',
        route: createRoute(robot.id, []),
      });

      expect(result.success).toBe(false);
      expect(state).toEqual(originalState);
    });
  });
});
describe('ASSIGN_TASK', () => {
  it('should assign a queued task to an idle robot', () => {
    const task = createTask();
    const robot = createRobot();

    const state = createState({
      tasks: [task],
      robots: [robot],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected successful assignment');
    }

    expect(result.state.tasks[0]).toEqual({
      ...task,
      status: 'in_progress',
      phase: 'TO_PICKUP',
      robotId: robot.id,
    });

    expect(result.state.robots[0]).toEqual({
      ...robot,
      status: 'busy',
      waitingReason: undefined,
    });

    expect(result.state.tick).toBe(state.tick);

    expect(result.events).toEqual([
      {
        type: 'TASK_ASSIGNED',
        taskId: task.id,
        robotId: robot.id,
      },
    ]);
  });

  it('should remove the previous route of the assigned robot', () => {
    const task = createTask();
    const robot = createRobot();

    const route = createRoute(robot.id, [
      {
        tick: 1,
        action: 'FORWARD',
        position: { x: 2, y: 2 },
        direction: 'UP',
      },
    ]);

    const state = createState({
      tasks: [task],
      robots: [robot],
      routes: [route],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected successful assignment');
    }

    expect(result.state.routes).toEqual([]);
  });

  it('should preserve routes of other robots', () => {
    const task = createTask();
    const robot = createRobot();

    const otherRobot = createRobot({
      id: 'robot-2',
      position: { x: 5, y: 5 },
    });

    const route = createRoute(robot.id, [
      {
        tick: 1,
        action: 'FORWARD',
        position: { x: 2, y: 2 },
        direction: 'UP',
      },
    ]);

    const otherRoute = createRoute(otherRobot.id, [
      {
        tick: 1,
        action: 'FORWARD',
        position: { x: 5, y: 4 },
        direction: 'UP',
      },
    ]);

    const state = createState({
      tasks: [task],
      robots: [robot, otherRobot],
      routes: [route, otherRoute],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected successful assignment');
    }

    expect(result.state.routes).toEqual([otherRoute]);
    expect(result.state.robots[1]).toEqual(otherRobot);
  });

  it('should reject a nonexistent task', () => {
    const robot = createRobot();

    const state = createState({
      robots: [robot],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: 'unknown-task',
      robotId: robot.id,
    });

    expect(result).toMatchObject({
      success: false,
      error: {
        code: 'TASK_NOT_FOUND',
        taskId: 'unknown-task',
      },
    });
  });

  it('should reject a nonexistent robot', () => {
    const task = createTask();

    const state = createState({
      tasks: [task],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: 'unknown-robot',
    });

    expect(result).toMatchObject({
      success: false,
      error: {
        code: 'ROBOT_NOT_FOUND',
        robotId: 'unknown-robot',
      },
    });
  });

  it.each([
    {
      status: 'in_progress',
      phase: 'TO_PICKUP',
      robotId: 'robot-1',
    },
    {
      status: 'completed',
      robotId: 'robot-1',
    },
    {
      status: 'failed',
      failureReason: 'NO_PATH',
    },
  ] as const)('should reject a task with status $status', (taskState) => {
    const task: Task = {
      id: 'task-1',
      pickupStationId: 'station-1',
      deliveryStationId: 'station-2',
      ...taskState,
    };

    const robot = createRobot();

    const state = createState({
      tasks: [task],
      robots: [robot],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(result).toMatchObject({
      success: false,
      error: {
        code: 'INVALID_TASK_STATE',
        taskId: task.id,
      },
    });
  });

  it.each(['busy', 'waiting', 'fault'] as const)(
    'should reject a robot with status %s',
    (status) => {
      const task = createTask();
      const robot =
        status === 'waiting'
          ? createRobot({ status, waitingReason: 'BLOCKED' })
          : createRobot({ status });

      const state = createState({
        tasks: [task],
        robots: [robot],
      });

      const result = applyCommand(state, {
        type: 'ASSIGN_TASK',
        taskId: task.id,
        robotId: robot.id,
      });

      expect(result).toMatchObject({
        success: false,
        error: {
          code: 'INVALID_ROBOT_STATE',
          robotId: robot.id,
        },
      });
    },
  );

  it('should reject a robot that already has an active task', () => {
    const task = createTask();
    const robot = createRobot();

    const activeTask: Task = {
      id: 'task-2',
      pickupStationId: 'station-1',
      deliveryStationId: 'station-2',
      robotId: robot.id,
      status: 'in_progress',
      phase: 'TO_PICKUP',
    };

    const state = createState({
      tasks: [task, activeTask],
      robots: [robot],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(result).toMatchObject({
      success: false,
      error: {
        code: 'INVALID_ROBOT_STATE',
        robotId: robot.id,
      },
    });
  });

  it('should preserve other tasks', () => {
    const task = createTask();
    const otherTask = createTask({ id: 'task-2' });
    const robot = createRobot();

    const state = createState({
      tasks: [task, otherTask],
      robots: [robot],
    });

    const result = applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Expected successful assignment');
    }

    expect(result.state.tasks[1]).toEqual(otherTask);
  });

  it('should not mutate the original state on success', () => {
    const task = createTask();
    const robot = createRobot();

    const state = createState({
      tasks: [task],
      robots: [robot],
    });

    const originalState = structuredClone(state);

    applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(state).toEqual(originalState);
  });

  it('should not mutate the original state on failure', () => {
    const task = createTask();
    const robot = createRobot({ status: 'busy' });

    const state = createState({
      tasks: [task],
      robots: [robot],
    });

    const originalState = structuredClone(state);

    applyCommand(state, {
      type: 'ASSIGN_TASK',
      taskId: task.id,
      robotId: robot.id,
    });

    expect(state).toEqual(originalState);
  });
});

function createActiveTask(
  robotId: string,
  phase: 'TO_PICKUP' | 'TO_DELIVERY' = 'TO_PICKUP',
): Extract<Task, { status: 'in_progress'; phase: 'TO_PICKUP' | 'TO_DELIVERY' }> {
  return { ...createTask(), robotId, status: 'in_progress', phase };
}

describe('FAIL_TASK', () => {
  it.each(['NO_PATH', 'NO_ROBOT_IN_COMPONENT'] as const)(
    'should fail a queued task with reason %s',
    (failureReason) => {
      const task = createTask();
      const state = createState({ tasks: [task] });
      const original = structuredClone(state);

      const result = applyCommand(state, {
        type: 'FAIL_TASK',
        taskId: task.id,
        failureReason,
      });

      if (!result.success) {
        throw new Error(result.error.message);
      }

      expect(result.state).toEqual({
        ...state,
        tasks: [{ ...task, status: 'failed', failureReason }],
      });

      expect(result.events).toEqual([{ type: 'TASK_FAILED', taskId: task.id, failureReason }]);

      expect(state).toEqual(original);
    },
  );

  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)('should fail an active task in %s', (phase) => {
    const robot = createRobot({ status: 'busy' });
    const other = createRobot({ id: 'robot-2', position: { x: 10, y: 10 } });
    const task = createActiveTask(robot.id, phase);
    const route = createRoute(robot.id, [
      { tick: 1, action: 'FORWARD', position: { x: 2, y: 2 }, direction: 'UP' },
    ]);
    const otherRoute = createRoute(other.id, [
      { tick: 1, action: 'FORWARD', position: { x: 10, y: 9 }, direction: 'UP' },
    ]);
    const state = createState({
      robots: [robot, other],
      tasks: [task],
      routes: [route, otherRoute],
    });
    const original = structuredClone(state);
    const result = applyCommand(state, {
      type: 'FAIL_TASK',
      taskId: task.id,
      failureReason: 'NO_PATH',
    });
    if (!result.success) throw new Error(result.error.message);
    expect(result.state).toEqual({
      ...state,
      tasks: [{ ...task, status: 'failed', failureReason: 'NO_PATH' }],
      robots: [
        { ...robot, status: phase === 'TO_PICKUP' ? 'idle' : 'fault', waitingReason: undefined },
        other,
      ],
      routes: [otherRoute],
    });
    expect(result.events).toContainEqual({
      type: 'TASK_FAILED',
      taskId: task.id,
      robotId: robot.id,
      phase,
      failureReason: 'NO_PATH',
    });
    if (phase === 'TO_DELIVERY')
      expect(result.events).toContainEqual({ type: 'ROBOT_FAULT', robotId: robot.id });
    expect(result.events).toHaveLength(phase === 'TO_PICKUP' ? 1 : 2);
    expect(state).toEqual(original);
  });

  it('should clear waiting reason when failing a task', () => {
    const robot = createRobot({ status: 'waiting', waitingReason: 'BLOCKED' });
    const task = createActiveTask(robot.id);
    const result = applyCommand(createState({ robots: [robot], tasks: [task] }), {
      type: 'FAIL_TASK',
      taskId: task.id,
      failureReason: 'NO_PATH',
    });
    if (!result.success) throw new Error(result.error.message);
    expect(result.state.robots[0].status).toBe('idle');
    expect(result.state.robots[0].waitingReason).toBeUndefined();
  });

  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)('should preserve fault in %s', (phase) => {
    const robot = createRobot({ status: 'fault' });
    const task = createActiveTask(robot.id, phase);
    const result = applyCommand(createState({ robots: [robot], tasks: [task] }), {
      type: 'FAIL_TASK',
      taskId: task.id,
      failureReason: 'NO_PATH',
    });
    if (!result.success) throw new Error(result.error.message);
    expect(result.state.robots[0].status).toBe('fault');
    expect(result.events).toEqual([
      { type: 'TASK_FAILED', taskId: task.id, robotId: robot.id, phase, failureReason: 'NO_PATH' },
    ]);
  });

  it('should reject an unknown task', () => {
    expect(
      applyCommand(createState(), {
        type: 'FAIL_TASK',
        taskId: 'missing-task',
        failureReason: 'NO_PATH',
      }),
    ).toMatchObject({ success: false, error: { code: 'TASK_NOT_FOUND', taskId: 'missing-task' } });
  });

  it('should reject an active task with a missing robot', () => {
    const task = createActiveTask('missing-robot');
    expect(
      applyCommand(createState({ tasks: [task] }), {
        type: 'FAIL_TASK',
        taskId: task.id,
        failureReason: 'NO_PATH',
      }),
    ).toMatchObject({
      success: false,
      error: { code: 'ROBOT_NOT_FOUND', robotId: 'missing-robot' },
    });
  });

  it.each(['LOADING', 'UNLOADING'] as const)('should reject failure during %s', (phase) => {
    const robot = createRobot({ status: 'busy' });
    const task: Task = {
      ...createTask(),
      robotId: robot.id,
      status: 'in_progress',
      phase,
      remainingHandlingTicks: 2,
    };
    const state = createState({ robots: [robot], tasks: [task] });
    const original = structuredClone(state);
    expect(
      applyCommand(state, { type: 'FAIL_TASK', taskId: task.id, failureReason: 'NO_PATH' }),
    ).toMatchObject({ success: false, error: { code: 'INVALID_TASK_STATE', taskId: task.id } });
    expect(state).toEqual(original);
  });

  it.each(['completed', 'failed'] as const)('should reject a %s task', (status) => {
    const task: Task =
      status === 'completed'
        ? { ...createTask(), status, robotId: 'robot-1' }
        : { ...createTask(), status, failureReason: 'NO_PATH' };
    const state = createState({ tasks: [task] });
    const original = structuredClone(state);
    expect(
      applyCommand(state, { type: 'FAIL_TASK', taskId: task.id, failureReason: 'NO_PATH' }),
    ).toMatchObject({ success: false, error: { code: 'INVALID_TASK_STATE', taskId: task.id } });
    expect(state).toEqual(original);
  });
});

describe('RESTORE_ROBOT cargo protection', () => {
  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)('should handle failed cargo in %s', (phase) => {
    const robot = createRobot({ status: 'fault' });
    const task: Task = {
      ...createActiveTask(robot.id, phase),
      status: 'failed',
      failureReason: 'NO_PATH',
    };
    const state = createState({ robots: [robot], tasks: [task] });
    const original = structuredClone(state);
    const result = applyCommand(state, { type: 'RESTORE_ROBOT', robotId: robot.id });
    if (phase === 'TO_DELIVERY') {
      expect(result).toMatchObject({
        success: false,
        error: { code: 'INVALID_ROBOT_STATE', robotId: robot.id },
      });
    } else {
      if (!result.success) throw new Error(result.error.message);
      expect(result.state.robots[0].status).toBe('idle');
      expect(result.state.tasks).toEqual([task]);
    }
    expect(state).toEqual(original);
  });

  it('should restore a robot with an active delivery task', () => {
    const robot = createRobot({ status: 'fault' });
    const task = createActiveTask(robot.id, 'TO_DELIVERY');
    const result = applyCommand(createState({ robots: [robot], tasks: [task] }), {
      type: 'RESTORE_ROBOT',
      robotId: robot.id,
    });
    if (!result.success) throw new Error(result.error.message);
    expect(result.state.robots[0]).toMatchObject({
      status: 'waiting',
      waitingReason: 'WAITING_FOR_PATH',
    });
    expect(result.state.tasks).toEqual([task]);
    expect(result.events).toEqual([{ type: 'ROBOT_RESTORED', robotId: robot.id }]);
  });
});

describe('RESUME_ROBOT', () => {
  it.each(['TO_PICKUP', 'TO_DELIVERY', 'none'] as const)(
    'should resume a waiting robot with %s task phase',
    (phase) => {
      const robot = createRobot({ status: 'waiting', waitingReason: 'BLOCKED' });
      const other = createRobot({ id: 'robot-2', position: { x: 10, y: 10 } });
      const tasks = phase === 'none' ? [] : [createActiveTask(robot.id, phase)];
      const state = createState({ robots: [robot, other], tasks });
      const original = structuredClone(state);
      const result = applyCommand(state, { type: 'RESUME_ROBOT', robotId: robot.id });
      if (!result.success) throw new Error(result.error.message);
      expect(result.state).toEqual({
        ...state,
        robots: [
          { ...robot, status: phase === 'none' ? 'idle' : 'busy', waitingReason: undefined },
          other,
        ],
      });
      expect(result.events).toEqual([{ type: 'ROBOT_RESUMED', robotId: robot.id }]);
      expect(state).toEqual(original);
    },
  );

  it.each(['idle', 'busy', 'fault'] as const)('should reject resuming a %s robot', (status) => {
    const robot = createRobot({ status });
    const state = createState({ robots: [robot] });
    const original = structuredClone(state);
    expect(applyCommand(state, { type: 'RESUME_ROBOT', robotId: robot.id })).toMatchObject({
      success: false,
      error: { code: 'INVALID_ROBOT_STATE', robotId: robot.id },
    });
    expect(state).toEqual(original);
  });

  it('should reject an unknown robot', () => {
    expect(
      applyCommand(createState(), { type: 'RESUME_ROBOT', robotId: 'missing-robot' }),
    ).toMatchObject({
      success: false,
      error: { code: 'ROBOT_NOT_FOUND', robotId: 'missing-robot' },
    });
  });
});
