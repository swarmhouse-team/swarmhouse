import { describe, it, expect, vi } from 'vitest';
import * as routing from '../routing';
import { createSimulationGrid } from '../test-utils/create-simulation-grid';

import { orchestrate } from './orchestrator';
import { applyCommand, tick } from '../core';

import type { OrchestratorConfig } from './types';
import type { SimulationState } from '../core';
import type {
  Grid,
  RobotState,
  RobotRoute,
  RouteStep,
  Task,
  RobotConfig,
  RobotWaitingReason,
} from '../contracts';

const config: OrchestratorConfig = {
  maxSearchTicks: 50,
};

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
            id: 'pickup-1',
            serviceCells: [{ x: 5, y: 5 }],
          },
          {
            id: 'pickup-2',
            serviceCells: [{ x: 15, y: 5 }],
          },
          {
            id: 'delivery-1',
            serviceCells: [{ x: 10, y: 10 }],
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
    position: { x: 2, y: 5 },
    direction: 'RIGHT' as const,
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

function createTask(
  overrides: Partial<Pick<Task, 'id' | 'pickupStationId' | 'deliveryStationId'>> = {},
): Extract<Task, { status: 'queued' }> {
  return {
    id: 'task-1',
    pickupStationId: 'pickup-1',
    deliveryStationId: 'delivery-1',
    status: 'queued',
    ...overrides,
  };
}

function createRoute(robotId: string, steps: readonly RouteStep[], startTick = 0): RobotRoute {
  return {
    robotId,
    startTick,
    steps,
  };
}
function createActiveTask(
  robotId: string,
  phase: 'TO_PICKUP' | 'TO_DELIVERY' = 'TO_PICKUP',
  overrides: Partial<Pick<Task, 'id' | 'pickupStationId' | 'deliveryStationId'>> = {},
): Extract<Task, { status: 'in_progress'; phase: 'TO_PICKUP' | 'TO_DELIVERY' }> {
  return {
    ...createTask(overrides),
    robotId,
    status: 'in_progress',
    phase,
  };
}

describe('orchestrate', () => {
  // Basic behavior

  it('should handle an empty task list', () => {
    const state = createState({
      robots: [createRobot()],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should fail a connected task when there are no robots', () => {
    const task = createTask();

    const state = createState({
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks).toEqual([
      { ...task, status: 'failed', failureReason: 'NO_ROBOT_IN_COMPONENT' },
    ]);
    expect(result.state.routes).toEqual([]);
    expect(result.events).toEqual([
      { type: 'TASK_FAILED', taskId: task.id, failureReason: 'NO_ROBOT_IN_COMPONENT' },
    ]);
    expect(result.errors).toEqual([]);
  });

  // Task assignment

  it('should assign a queued task to an available robot', () => {
    const robot = createRobot();
    const task = createTask();

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0]).toMatchObject({
      id: task.id,
      robotId: robot.id,
      status: 'in_progress',
      phase: 'TO_PICKUP',
    });

    expect(result.state.robots[0].status).toBe('busy');

    expect(result.state.routes).toHaveLength(1);
    expect(result.state.routes[0].robotId).toBe(robot.id);
    expect(result.state.routes[0].startTick).toBe(state.tick);
    expect(result.state.routes[0].steps).toHaveLength(3);

    expect(result.errors).toEqual([]);
  });

  it('should emit TASK_ASSIGNED when assigning a task', () => {
    const robot = createRobot();
    const task = createTask();

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.events).toEqual([
      {
        type: 'TASK_ASSIGNED',
        taskId: task.id,
        robotId: robot.id,
      },
    ]);
  });

  it('should not assign a task to a busy robot', () => {
    const task = createTask();

    const state = createState({
      robots: [createRobot({ status: 'busy' })],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks).toEqual([task]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not assign a task to a faulty robot', () => {
    const task = createTask();

    const state = createState({
      robots: [createRobot({ status: 'fault' })],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks).toEqual([task]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not assign a task to a waiting robot', () => {
    const task = createTask();

    const state = createState({
      robots: [
        createRobot({
          status: 'waiting',
          waitingReason: 'BLOCKED',
        }),
      ],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks).toEqual([task]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  // Candidate selection

  it('should select the robot with the shortest route', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 0, y: 5 },
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 5, y: 3 },
      direction: 'DOWN',
    });

    const state = createState({
      robots: [robotA, robotB],
      tasks: [createTask()],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].robotId).toBe(robotB.id);
    expect(result.state.routes[0].robotId).toBe(robotB.id);
    expect(result.state.routes[0].steps).toHaveLength(2);
    expect(result.errors).toEqual([]);
  });

  it('should consider robot direction when comparing routes', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 4, y: 5 },
      direction: 'LEFT',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 5, y: 3 },
      direction: 'DOWN',
    });

    const state = createState({
      robots: [robotA, robotB],
      tasks: [createTask()],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].robotId).toBe(robotB.id);
    expect(result.state.routes[0].steps).toHaveLength(2);
    expect(result.errors).toEqual([]);
  });

  it('should select the first robot when route costs are equal', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 3, y: 5 },
      direction: 'RIGHT',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 7, y: 5 },
      direction: 'LEFT',
    });

    const state = createState({
      robots: [robotA, robotB],
      tasks: [createTask()],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].robotId).toBe(robotA.id);
    expect(result.errors).toEqual([]);
  });

  it('should skip a robot that cannot reach the pickup station', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 3, y: 5 },
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 10, y: 5 },
      direction: 'LEFT',
    });

    const state = createState();

    state.grid = createSimulationGrid({
      ...state.grid,
      obstacles: Array.from({ length: 20 }, (_, y) => ({
        x: 4,
        y,
      })),
    });

    state.robots = [robotA, robotB];
    state.tasks = [createTask()];

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].robotId).toBe(robotB.id);
    expect(result.errors).toEqual([]);
  });

  // Unavailable routes

  it('should keep a task queued when no route is available', () => {
    const task = createTask();

    const blockingRobot = createRobot({
      id: 'robot-blocking',
      position: { x: 5, y: 5 },
      status: 'fault',
    });

    const state = createState({
      robots: [createRobot(), blockingRobot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks).toEqual([task]);
    expect(result.state.routes).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should keep a task queued when the search limit is reached', () => {
    const task = createTask();

    const state = createState({
      robots: [createRobot()],
      tasks: [task],
    });

    const result = orchestrate(state, {
      maxSearchTicks: 1,
    });

    expect(result.state.tasks).toEqual([task]);
    expect(result.state.routes).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  describe('Static pickup reachability', () => {
    const grid: Grid = {
      width: 7,
      height: 1,
      obstacles: [{ x: 2, y: 0 }],
      stations: [
        { id: 'pickup-1', serviceCells: [{ x: 6, y: 0 }] },
        { id: 'pickup-2', serviceCells: [{ x: 1, y: 0 }] },
        { id: 'delivery-1', serviceCells: [{ x: 5, y: 0 }] },
        { id: 'delivery-2', serviceCells: [{ x: 0, y: 0 }] },
      ],
    };

    const leftRobot = createRobot({ position: { x: 0, y: 0 } });
    const shortConfig: OrchestratorConfig = { maxSearchTicks: 8 };

    it.each([1, 2])(
      'should fail a queued task when pickup is unreachable for all %i robots',
      (robotCount) => {
        const task = createTask();
        const robots = [
          leftRobot,
          ...(robotCount === 2 ? [createRobot({ id: 'robot-2', position: { x: 1, y: 0 } })] : []),
        ];
        const state = createState({ grid, robots, tasks: [task] });
        const original = structuredClone(state);

        const result = orchestrate(state, shortConfig);

        expect(result.state).toEqual({
          ...state,
          tasks: [{ ...task, status: 'failed', failureReason: 'NO_ROBOT_IN_COMPONENT' }],
        });
        expect(result.events).toEqual([
          { type: 'TASK_FAILED', taskId: task.id, failureReason: 'NO_ROBOT_IN_COMPONENT' },
        ]);
        expect(result.errors).toEqual([]);
        expect(state).toEqual(original);

        expect(orchestrate(result.state, shortConfig)).toEqual({
          state: result.state,
          events: [],
          errors: [],
        });
      },
    );

    it.each(['busy', 'fault', 'waiting'] as const)(
      'should keep a task queued when a potentially reachable robot is %s',
      (status) => {
        const task = createTask();
        const other = createRobot({
          id: 'robot-2',
          position: { x: 3, y: 0 },
          ...(status === 'waiting'
            ? { status: 'waiting' as const, waitingReason: 'WAITING_FOR_PATH' as const }
            : { status }),
        });

        const activeTask = createActiveTask(other.id, 'TO_PICKUP', { id: 'active-task' });
        const state = createState({
          grid,
          robots: [leftRobot, other],
          tasks: status === 'fault' ? [task] : [task, activeTask],
        });

        const result = orchestrate(state, shortConfig);

        expect(result.state.tasks[0]).toEqual(task);
        expect(result.events.some((event) => event.type === 'TASK_FAILED')).toBe(false);
        expect(result.errors).toEqual([]);
      },
    );

    it('should keep a task queued when one robot is outside the common sector and another is blocked', () => {
      const task = createTask();
      const state = createState({
        grid,
        robots: [
          leftRobot,
          createRobot({ id: 'robot-2', position: { x: 3, y: 0 } }),
          createRobot({ id: 'blocker', position: { x: 4, y: 0 }, status: 'fault' }),
        ],
        tasks: [task],
      });

      const result = orchestrate(state, shortConfig);

      expect(result.state.tasks).toEqual([task]);
      expect(result.state.routes).toEqual([]);
      expect(result.events).toEqual([]);
      expect(result.errors).toEqual([]);
    });

    it('should keep a task queued when one robot is outside the common sector and another reaches SEARCH_LIMIT', () => {
      const task = createTask();
      const state = createState({
        grid,
        robots: [leftRobot, createRobot({ id: 'robot-2', position: { x: 3, y: 0 } })],
        tasks: [task],
      });

      const result = orchestrate(state, { maxSearchTicks: 1 });

      expect(result.state.tasks).toEqual([task]);
      expect(result.state.routes).toEqual([]);
      expect(result.events).toEqual([]);
      expect(result.errors).toEqual([]);
    });

    it('should fail an unreachable task and assign the next task in the same cycle', () => {
      const taskA = createTask({ id: 'task-a' });
      const taskB = createTask({
        id: 'task-b',
        pickupStationId: 'pickup-2',
        deliveryStationId: 'delivery-2',
      });
      const state = createState({ grid, robots: [leftRobot], tasks: [taskA, taskB] });

      const result = orchestrate(state, shortConfig);

      expect(result.state.tasks).toEqual([
        { ...taskA, status: 'failed', failureReason: 'NO_ROBOT_IN_COMPONENT' },
        { ...taskB, status: 'in_progress', robotId: leftRobot.id, phase: 'TO_PICKUP' },
      ]);
      expect(result.state.routes).toHaveLength(1);
      expect(result.state.routes[0]?.robotId).toBe(leftRobot.id);
      expect(result.events).toEqual([
        { type: 'TASK_FAILED', taskId: taskA.id, failureReason: 'NO_ROBOT_IN_COMPONENT' },
        { type: 'TASK_ASSIGNED', taskId: taskB.id, robotId: leftRobot.id },
      ]);
      expect(result.state.tick).toBe(state.tick);
      expect(result.errors).toEqual([]);
    });
  });

  describe('Static delivery reachability', () => {
    const grid: Grid = {
      width: 7,
      height: 3,
      obstacles: [
        ...Array.from({ length: 3 }, (_, y) => ({
          x: 3,
          y,
        })),
        { x: 0, y: 0 },
        { x: 6, y: 1 },
      ],
      stations: [
        {
          id: 'pickup-1',
          serviceCells: [
            { x: 2, y: 1 },
            { x: 4, y: 1 },
          ],
        },
        {
          id: 'pickup-2',
          serviceCells: [
            { x: 0, y: 1 },
            { x: 1, y: 0 },
          ],
        },
        {
          id: 'delivery-1',
          serviceCells: [
            { x: 5, y: 1 },
            { x: 6, y: 0 },
            { x: 6, y: 2 },
          ],
        },
      ],
    };

    const shortConfig: OrchestratorConfig = {
      maxSearchTicks: 12,
    };

    it.each(['idle', 'fault', 'none'] as const)(
      'should fail a task with unreachable delivery when robot availability is %s',
      (availability) => {
        const task = createTask({
          pickupStationId: 'pickup-2',
        });

        const robots =
          availability === 'none'
            ? []
            : [
                createRobot({
                  position: { x: 1, y: 1 },
                  status: availability,
                }),
              ];

        const state = createState({
          grid,
          robots,
          tasks: [task],
        });

        const original = structuredClone(state);

        const result = orchestrate(state, shortConfig);

        expect(result.state).toEqual({
          ...state,
          tasks: [
            {
              ...task,
              status: 'failed',
              failureReason: 'NO_PATH',
            },
          ],
        });

        expect(result.events).toEqual([
          {
            type: 'TASK_FAILED',
            taskId: task.id,
            failureReason: 'NO_PATH',
          },
        ]);

        expect(result.errors).toEqual([]);
        expect(state).toEqual(original);

        expect(orchestrate(result.state, shortConfig)).toEqual({
          state: result.state,
          events: [],
          errors: [],
        });
      },
    );

    it('should skip routing when only the pickup sector has a robot', () => {
      const task = createTask();
      const robot = createRobot({ position: { x: 2, y: 1 } });
      const state = createState({ grid, robots: [robot], tasks: [task] });
      const search = vi.spyOn(routing, 'findRoute');

      try {
        const result = orchestrate(state, shortConfig);

        expect(search).not.toHaveBeenCalled();
        expect(result.state.tasks).toEqual([
          { ...task, status: 'failed', failureReason: 'NO_ROBOT_IN_COMPONENT' },
        ]);
        expect(result.events).toEqual([
          { type: 'TASK_FAILED', taskId: task.id, failureReason: 'NO_ROBOT_IN_COMPONENT' },
        ]);
        expect(result.errors).toEqual([]);
      } finally {
        search.mockRestore();
      }
    });

    it.each([
      { robotX: 1, pickupX: 2, direction: 'RIGHT' as const },
      { robotX: 5, pickupX: 4, direction: 'LEFT' as const },
    ])(
      'should assign a task to a robot in either shared component at x=$robotX',
      ({ robotX, pickupX, direction }) => {
        const robot = createRobot({
          position: { x: robotX, y: 1 },
          direction,
        });

        const task = createTask();

        const state = createState({
          grid: {
            width: 7,
            height: 3,
            obstacles: [
              { x: 3, y: 0 },
              { x: 3, y: 1 },
              { x: 3, y: 2 },
            ],
            stations: [
              {
                id: 'pickup-1',
                serviceCells: [
                  { x: 2, y: 1 },
                  { x: 4, y: 1 },
                ],
              },
              {
                id: 'delivery-1',
                serviceCells: [
                  { x: 2, y: 2 },
                  { x: 4, y: 2 },
                ],
              },
            ],
          },
          robots: [robot],
          tasks: [task],
        });

        const original = structuredClone(state);

        const result = orchestrate(state, shortConfig);

        expect(result.state.tasks[0]).toEqual({
          ...task,
          status: 'in_progress',
          robotId: robot.id,
          phase: 'TO_PICKUP',
        });

        expect(result.state.routes).toHaveLength(1);
        expect(result.state.routes[0].steps.at(-1)?.position).toEqual({
          x: pickupX,
          y: 1,
        });

        expect(result.errors).toEqual([]);
        expect(state).toEqual(original);
      },
    );

    it('should select a robot that can reach a deliverable pickup cell', () => {
      const robotA = createRobot({
        id: 'robot-a',
        position: { x: 2, y: 1 },
      });

      const robotB = createRobot({
        id: 'robot-b',
        position: { x: 4, y: 2 },
        direction: 'UP',
      });

      const task = createTask();

      const state = createState({
        grid,
        robots: [robotA, robotB],
        tasks: [task],
      });

      const search = vi.spyOn(routing, 'findRoute');
      let result: ReturnType<typeof orchestrate>;
      try {
        result = orchestrate(state, shortConfig);
        expect(search.mock.calls.map(([request]) => request.robot.id)).toEqual([robotB.id]);
      } finally {
        search.mockRestore();
      }

      expect(result.state.tasks[0]).toEqual({
        ...task,
        status: 'in_progress',
        robotId: robotB.id,
        phase: 'TO_PICKUP',
      });

      expect(result.state.robots[0].status).toBe('idle');
      expect(result.state.robots[1].status).toBe('busy');

      expect(result.state.routes).toHaveLength(1);
      expect(result.state.routes[0].robotId).toBe(robotB.id);

      expect(result.state.routes[0].steps.at(-1)?.position).toEqual({
        x: 4,
        y: 1,
      });

      expect(result.events).toEqual([
        {
          type: 'TASK_ASSIGNED',
          taskId: task.id,
          robotId: robotB.id,
        },
      ]);

      expect(result.errors).toEqual([]);
    });

    it.each(['pickup-1', 'pickup-2'])(
      'should fail an active pickup task when delivery cannot be reached from the robot area: %s',
      (pickupStationId) => {
        const robot = createRobot({
          position: { x: 2, y: 1 },
          status: 'busy',
        });

        const task = createActiveTask(robot.id, 'TO_PICKUP', {
          pickupStationId,
        });

        const state = createState({
          grid,
          robots: [robot],
          tasks: [task],
        });

        const result = orchestrate(state, shortConfig);

        expect(result.state.tasks[0]).toEqual({
          ...task,
          status: 'failed',
          failureReason: 'NO_PATH',
        });

        expect(result.state.robots[0].status).toBe('idle');
        expect(result.state.routes).toEqual([]);

        expect(result.events).toEqual([
          {
            type: 'TASK_FAILED',
            taskId: task.id,
            robotId: robot.id,
            phase: 'TO_PICKUP',
            failureReason: 'NO_PATH',
          },
        ]);

        expect(result.errors).toEqual([]);
      },
    );
  });

  // Flexible FIFO

  it('should assign the next task when the first task is blocked', () => {
    const robot = createRobot({
      position: { x: 12, y: 5 },
    });

    const blockingRobot = createRobot({
      id: 'robot-blocking',
      position: { x: 5, y: 5 },
      status: 'fault',
    });

    const taskA = createTask({
      id: 'task-a',
      pickupStationId: 'pickup-1',
    });

    const taskB = createTask({
      id: 'task-b',
      pickupStationId: 'pickup-2',
    });

    const state = createState({
      robots: [robot, blockingRobot],
      tasks: [taskA, taskB],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0]).toEqual(taskA);

    expect(result.state.tasks[1]).toMatchObject({
      id: taskB.id,
      robotId: robot.id,
      status: 'in_progress',
      phase: 'TO_PICKUP',
    });

    expect(result.errors).toEqual([]);
  });

  it('should distribute multiple tasks between available robots', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 2, y: 5 },
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 12, y: 5 },
    });

    const taskA = createTask({
      id: 'task-a',
      pickupStationId: 'pickup-1',
    });

    const taskB = createTask({
      id: 'task-b',
      pickupStationId: 'pickup-2',
    });

    const state = createState({
      robots: [robotA, robotB],
      tasks: [taskA, taskB],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].robotId).toBe(robotA.id);
    expect(result.state.tasks[1].robotId).toBe(robotB.id);

    expect(result.state.tasks.map((task) => task.status)).toEqual(['in_progress', 'in_progress']);

    expect(result.state.routes).toHaveLength(2);
    expect(result.events).toHaveLength(2);
    expect(result.errors).toEqual([]);
  });

  it('should not assign multiple tasks to the same robot', () => {
    const taskA = createTask({
      id: 'task-a',
    });

    const taskB = createTask({
      id: 'task-b',
      pickupStationId: 'pickup-2',
    });

    const state = createState({
      robots: [createRobot()],
      tasks: [taskA, taskB],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].status).toBe('in_progress');
    expect(result.state.tasks[1]).toEqual(taskB);
    expect(result.state.routes).toHaveLength(1);
    expect(result.errors).toEqual([]);
  });

  it('should exclude an idle robot that already has an active task from assignment', () => {
    const robotA = createRobot({
      id: 'robot-a',
      status: 'idle',
      position: { x: 5, y: 5 },
      direction: 'RIGHT',
    });

    const robotB = createRobot({
      id: 'robot-b',
      status: 'idle',
      position: { x: 15, y: 17 },
      direction: 'UP',
    });

    const activeTask: Task = {
      ...createTask({ id: 'active-task' }),
      robotId: robotA.id,
      status: 'in_progress',
      phase: 'LOADING',
      remainingHandlingTicks: 2,
    };

    const queuedTask = createTask({
      id: 'queued-task',
      pickupStationId: 'pickup-2',
    });

    const state = createState({
      robots: [robotA, robotB],
      tasks: [activeTask, queuedTask],
    });

    const original = structuredClone(state);
    const search = vi.spyOn(routing, 'findRoute');

    try {
      const result = orchestrate(state, config);

      expect(search.mock.calls.map(([request]) => request.robot.id)).toEqual([robotB.id]);

      expect(result.state.tasks[0]).toEqual(activeTask);

      expect(result.state.tasks[1]).toEqual({
        ...queuedTask,
        status: 'in_progress',
        robotId: robotB.id,
        phase: 'TO_PICKUP',
      });

      expect(result.state.robots[0]).toEqual(robotA);
      expect(result.state.robots[1].status).toBe('busy');

      expect(result.state.routes).toHaveLength(1);
      expect(result.state.routes[0].robotId).toBe(robotB.id);

      expect(result.events).toEqual([
        {
          type: 'TASK_ASSIGNED',
          taskId: queuedTask.id,
          robotId: robotB.id,
        },
      ]);

      expect(result.errors).toEqual([]);
      expect(state).toEqual(original);
    } finally {
      search.mockRestore();
    }
  });

  // Special cases

  it('should assign a task without a route when the robot is already at pickup', () => {
    const robot = createRobot({
      position: { x: 5, y: 5 },
    });

    const state = createState({
      robots: [robot],
      tasks: [createTask()],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0]).toMatchObject({
      robotId: robot.id,
      status: 'in_progress',
      phase: 'TO_PICKUP',
    });

    expect(result.state.robots[0].status).toBe('busy');
    expect(result.state.routes).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should replace the route of an idle robot returning home', () => {
    const robot = createRobot({
      direction: 'LEFT',
    });

    const homeRoute = createRoute(robot.id, [
      {
        tick: 1,
        action: 'FORWARD',
        position: { x: 1, y: 5 },
        direction: 'LEFT',
      },
    ]);

    const state = createState({
      robots: [robot],
      routes: [homeRoute],
      tasks: [createTask()],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks[0].robotId).toBe(robot.id);
    expect(result.state.tasks[0].status).toBe('in_progress');

    expect(result.state.routes).toHaveLength(1);
    expect(result.state.routes[0]).not.toEqual(homeRoute);

    const steps = result.state.routes[0].steps;

    expect(steps[steps.length - 1].position).toEqual({
      x: 5,
      y: 5,
    });

    expect(result.errors).toEqual([]);
  });

  it('should skip a task when the pickup station does not exist', () => {
    const task = createTask({
      pickupStationId: 'missing-station',
    });

    const state = createState({
      robots: [createRobot()],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.tasks).toEqual([task]);
    expect(result.state.routes).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  // Immutability

  it('should not mutate the original state', () => {
    const state = createState({
      robots: [createRobot()],
      tasks: [createTask()],
    });

    const originalState = structuredClone(state);

    orchestrate(state, config);

    expect(state).toEqual(originalState);
  });

  // Simulation time

  it('should not advance the simulation tick', () => {
    const state = createState({
      tick: 10,
      robots: [createRobot()],
      tasks: [createTask()],
    });

    const result = orchestrate(state, config);

    expect(result.state.tick).toBe(10);
    expect(result.state.routes[0].startTick).toBe(10);
    expect(result.state.routes[0].steps[0].tick).toBe(11);
    expect(result.errors).toEqual([]);
  });
  // Active task route planning

  it('should plan a missing route for a task in TO_PICKUP', () => {
    const robot = createRobot({
      status: 'busy',
    });

    const task = createActiveTask(robot.id, 'TO_PICKUP');

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.routes).toHaveLength(1);

    const route = result.state.routes[0];

    expect(route.robotId).toBe(robot.id);
    expect(route.startTick).toBe(state.tick);
    expect(route.steps).toHaveLength(3);

    expect(route.steps[route.steps.length - 1].position).toEqual({
      x: 5,
      y: 5,
    });

    expect(result.state.tasks).toEqual([task]);
    expect(result.state.robots[0].status).toBe('busy');
    expect(result.errors).toEqual([]);
  });

  it('should plan a missing route for a task in TO_DELIVERY', () => {
    const robot = createRobot({
      position: { x: 5, y: 5 },
      direction: 'RIGHT',
      status: 'busy',
    });

    const task = createActiveTask(robot.id, 'TO_DELIVERY');

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state.routes).toHaveLength(1);

    const route = result.state.routes[0];

    expect(route.robotId).toBe(robot.id);
    expect(route.startTick).toBe(state.tick);
    expect(route.steps).toHaveLength(11);

    expect(route.steps[route.steps.length - 1].position).toEqual({
      x: 10,
      y: 10,
    });

    expect(result.state.tasks).toEqual([task]);
    expect(result.state.robots[0].status).toBe('busy');
    expect(result.errors).toEqual([]);
  });
  it('should not replace an existing active task route', () => {
    const robot = createRobot({
      status: 'busy',
      position: { x: 4, y: 5 },
    });

    const task = createActiveTask(robot.id);

    const route = createRoute(robot.id, [
      {
        tick: 1,
        action: 'FORWARD',
        position: { x: 5, y: 5 },
        direction: 'RIGHT',
      },
    ]);

    const state = createState({
      robots: [robot],
      tasks: [task],
      routes: [route],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.state.routes[0]).toBe(route);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not plan a route for a faulty robot', () => {
    const robot = createRobot({
      status: 'fault',
    });

    const task = createActiveTask(robot.id);

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not plan a route during LOADING', () => {
    const robot = createRobot({
      status: 'busy',
      position: { x: 5, y: 5 },
    });

    const task: Task = {
      ...createTask(),
      robotId: robot.id,
      status: 'in_progress',
      phase: 'LOADING',
      remainingHandlingTicks: 2,
    };

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not plan a route during UNLOADING', () => {
    const robot = createRobot({
      status: 'busy',
      position: { x: 10, y: 10 },
    });

    const task: Task = {
      ...createTask(),
      robotId: robot.id,
      status: 'in_progress',
      phase: 'UNLOADING',
      remainingHandlingTicks: 2,
    };

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });
  it('should skip completed and failed tasks', () => {
    const robot = createRobot({ status: 'busy' });

    const completedTask: Task = {
      ...createTask({ id: 'completed-task' }),
      robotId: robot.id,
      status: 'completed',
    };

    const failedTask: Task = {
      ...createTask({ id: 'failed-task' }),
      robotId: robot.id,
      status: 'failed',
      phase: 'TO_PICKUP',
      failureReason: 'NO_PATH',
    };

    const state = createState({
      robots: [robot],
      tasks: [completedTask, failedTask],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should skip an active task when its robot does not exist', () => {
    const state = createState({
      tasks: [createActiveTask('missing-robot')],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should skip an active task when its target station does not exist', () => {
    const robot = createRobot({ status: 'busy' });

    const task = createActiveTask(robot.id, 'TO_DELIVERY', {
      deliveryStationId: 'missing-station',
    });

    const state = createState({
      robots: [robot],
      tasks: [task],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not assign an empty route when the robot is already at its goal', () => {
    const robot = createRobot({
      status: 'busy',
      position: { x: 5, y: 5 },
    });

    const state = createState({
      robots: [robot],
      tasks: [createActiveTask(robot.id)],
    });

    const result = orchestrate(state, config);

    expect(result.state).toEqual(state);
    expect(result.state.routes).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should set a robot waiting when the search limit is reached', () => {
    const robot = createRobot({ status: 'busy' });
    const task = createActiveTask(robot.id);
    const state = createState({ robots: [robot], tasks: [task] });
    const original = structuredClone(state);
    const result = orchestrate(state, { maxSearchTicks: 1 });
    expect(result.state).toEqual({
      ...state,
      robots: [{ ...robot, status: 'waiting', waitingReason: 'WAITING_FOR_PATH' }],
    });
    expect(result.events).toEqual([
      { type: 'ROBOT_WAITING', robotId: robot.id, reason: 'WAITING_FOR_PATH' },
    ]);
    expect(result.errors).toEqual([]);
    expect(state).toEqual(original);
  });

  it('should consider newly planned routes when planning subsequent routes', () => {
    const robotA = createRobot({
      id: 'robot-a',
      status: 'busy',
      position: { x: 4, y: 5 },
      direction: 'RIGHT',
    });

    const robotB = createRobot({
      id: 'robot-b',
      status: 'busy',
      position: { x: 6, y: 5 },
      direction: 'LEFT',
    });

    const taskA = createActiveTask(robotA.id, 'TO_PICKUP', {
      id: 'task-a',
    });

    const taskB = createActiveTask(robotB.id, 'TO_PICKUP', {
      id: 'task-b',
    });

    const state = createState({
      robots: [robotA, robotB],
      tasks: [taskA, taskB],
    });

    const result = orchestrate(state, {
      maxSearchTicks: 5,
    });

    expect(result.state.routes).toHaveLength(1);
    expect(result.state.routes[0].robotId).toBe(robotA.id);
    expect(result.state.tasks).toEqual([taskA, taskB]);
    expect(result.errors).toEqual([]);
  });

  it('should not mutate the original state when planning active task routes', () => {
    const robot = createRobot({ status: 'busy' });

    const state = createState({
      robots: [robot],
      tasks: [createActiveTask(robot.id)],
    });

    const originalState = structuredClone(state);

    orchestrate(state, config);

    expect(state).toEqual(originalState);
  });

  // Routing failures and recovery
  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
    'should fail an active task on NO_PATH in %s',
    (phase) => {
      const robot = createRobot({ status: 'busy', position: { x: 0, y: 0 } });
      const task = createActiveTask(robot.id, phase);
      const state = createState({
        grid: {
          width: 3,
          height: 1,
          obstacles: [{ x: 1, y: 0 }],
          stations: [
            { id: 'pickup-1', serviceCells: [{ x: 2, y: 0 }] },
            { id: 'delivery-1', serviceCells: [{ x: 2, y: 0 }] },
          ],
        },
        robots: [robot],
        tasks: [task],
      });
      const original = structuredClone(state);
      const result = orchestrate(state, { maxSearchTicks: 6 });
      expect(result.state.tasks).toEqual([{ ...task, status: 'failed', failureReason: 'NO_PATH' }]);
      expect(result.state.robots[0].status).toBe(phase === 'TO_PICKUP' ? 'idle' : 'fault');
      expect(result.state.routes).toEqual([]);
      expect(result.events).toContainEqual({
        type: 'TASK_FAILED',
        taskId: task.id,
        robotId: robot.id,
        phase,
        failureReason: 'NO_PATH',
      });
      if (phase === 'TO_DELIVERY')
        expect(result.events).toContainEqual({ type: 'ROBOT_FAULT', robotId: robot.id });
      expect(result.errors).toEqual([]);
      expect(state).toEqual(original);
      expect(orchestrate(result.state, config)).toEqual({
        state: result.state,
        events: [],
        errors: [],
      });
    },
  );

  it.each(['busy', 'waiting'] as const)(
    'should cancel an unsafe route before planning for a %s robot',
    (status) => {
      const robot = createRobot({
        position: { x: 0, y: 0 },
        direction: 'RIGHT',
        ...(status === 'waiting'
          ? {
              status: 'waiting' as const,
              waitingReason: 'WAITING_FOR_PATH' as const,
            }
          : { status }),
      });

      const other = createRobot({
        id: 'robot-2',
        position: { x: 1, y: 0 },
        direction: 'LEFT',
        status: 'idle',
      });

      const route = createRoute(other.id, [
        {
          tick: 1,
          action: 'FORWARD',
          position: { x: 0, y: 0 },
          direction: 'LEFT',
        },
      ]);

      const task = createActiveTask(robot.id);

      const state = createState({
        grid: {
          width: 2,
          height: 1,
          obstacles: [],
          stations: [
            { id: 'pickup-1', serviceCells: [{ x: 1, y: 0 }] },
            { id: 'delivery-1', serviceCells: [{ x: 0, y: 0 }] },
          ],
        },
        robots: [robot, other],
        tasks: [task],
        routes: [route],
      });

      const original = structuredClone(state);

      const result = orchestrate(state, { maxSearchTicks: 6 });

      expect(result.state).toEqual({
        ...state,
        robots: [
          {
            ...robot,
            status: 'waiting',
            waitingReason: 'BLOCKED',
          },
          other,
        ],
        routes: [],
      });

      expect(result.events).toEqual([
        {
          type: 'ROUTE_CANCELLED',
          robotId: other.id,
        },
        {
          type: 'ROBOT_WAITING',
          robotId: robot.id,
          reason: 'BLOCKED',
        },
      ]);

      expect(result.errors).toEqual([]);
      expect(state).toEqual(original);

      expect(orchestrate(result.state, { maxSearchTicks: 6 })).toEqual({
        state: result.state,
        events: [],
        errors: [],
      });
    },
  );

  it.each(['WAITING_FOR_PATH', 'BLOCKED'] as const)(
    'should handle SEARCH_LIMIT while waiting for %s',
    (waitingReason) => {
      const robot = createRobot({ status: 'waiting', waitingReason });
      const state = createState({ robots: [robot], tasks: [createActiveTask(robot.id)] });
      const result = orchestrate(state, { maxSearchTicks: 1 });
      expect(result.state).toEqual({
        ...state,
        robots: [{ ...robot, waitingReason: 'WAITING_FOR_PATH' }],
      });
      expect(result.events).toEqual(
        waitingReason === 'WAITING_FOR_PATH'
          ? []
          : [{ type: 'ROBOT_WAITING', robotId: robot.id, reason: 'WAITING_FOR_PATH' }],
      );
      expect(result.errors).toEqual([]);
    },
  );

  it('should preserve an active task when a faulty robot blocks the goal', () => {
    const robot = createRobot({ status: 'busy' });
    const other = createRobot({ id: 'robot-blocking', position: { x: 5, y: 5 }, status: 'fault' });
    const state = createState({ robots: [robot, other], tasks: [createActiveTask(robot.id)] });
    const result = orchestrate(state, { maxSearchTicks: 6 });
    expect(result.state).toEqual({
      ...state,
      robots: [{ ...robot, status: 'waiting', waitingReason: 'BLOCKED' }, other],
    });
    expect(result.errors).toEqual([]);
  });

  it('should retry planning and resume when a route becomes available', () => {
    const robot = createRobot({ status: 'busy' });
    const task = createActiveTask(robot.id);
    const state = createState({ robots: [robot], tasks: [task] });
    const first = orchestrate(state, { maxSearchTicks: 1 });
    expect(first.state.robots[0].status).toBe('waiting');
    expect(first.state.routes).toEqual([]);
    const second = orchestrate(first.state, config);
    expect(second.state.robots[0]).toEqual({ ...robot, status: 'busy', waitingReason: undefined });
    expect(second.state.tasks).toEqual([task]);
    expect(second.state.routes).toHaveLength(1);
    expect(second.state.routes[0].robotId).toBe(robot.id);
    expect(second.state.routes[0].steps).toHaveLength(3);
    expect(second.events).toEqual([]);
    expect(second.errors).toEqual([]);
    expect(first.state.robots[0].status).toBe('waiting');
    expect(first.state.routes).toEqual([]);
  });

  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
    'should resume a waiting robot already at its goal in %s',
    (phase) => {
      const robot = createRobot({
        status: 'waiting',
        waitingReason: 'WAITING_FOR_PATH',
        position: phase === 'TO_PICKUP' ? { x: 5, y: 5 } : { x: 10, y: 10 },
      });
      const state = createState({ robots: [robot], tasks: [createActiveTask(robot.id, phase)] });
      const original = structuredClone(state);
      const result = orchestrate(state, config);
      expect(result.state).toEqual({
        ...state,
        robots: [{ ...robot, status: 'busy', waitingReason: undefined }],
      });
      expect(result.events).toEqual([{ type: 'ROBOT_RESUMED', robotId: robot.id }]);
      expect(result.errors).toEqual([]);
      expect(state).toEqual(original);
      expect(orchestrate(result.state, config)).toEqual({
        state: result.state,
        events: [],
        errors: [],
      });
    },
  );
});

// Home route planning

describe('orchestrate home routes', () => {
  const shortConfig: OrchestratorConfig = { maxSearchTicks: 10 };

  function homeConfig(
    robot: RobotState,
    homePosition: RobotConfig['homePosition'] = { x: 4, y: 5 },
    homeDirection: RobotConfig['homeDirection'] = 'RIGHT',
  ): RobotConfig {
    return {
      id: robot.id,
      name: robot.id,
      initialPosition: robot.position,
      initialDirection: robot.direction,
      homePosition,
      homeDirection,
    };
  }

  function parkingState(robot = createRobot(), overrides: Parameters<typeof createState>[0] = {}) {
    return createState({ robots: [robot], robotConfigs: [homeConfig(robot)], ...overrides });
  }

  it('should plan a home route and keep the robot idle', () => {
    const robot = createRobot();
    const state = parkingState(robot);
    const result = orchestrate(state, shortConfig);
    expect(result.state.routes).toEqual([
      createRoute(robot.id, [
        { tick: 1, action: 'FORWARD', position: { x: 3, y: 5 }, direction: 'RIGHT' },
        { tick: 2, action: 'FORWARD', position: { x: 4, y: 5 }, direction: 'RIGHT' },
      ]),
    ]);
    expect(result.state.robots[0]).toMatchObject(robot);
    expect(result.state.tasks).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('should not create an empty route when already parked', () => {
    const state = parkingState(createRobot({ position: { x: 4, y: 5 } }));
    expect(orchestrate(state, shortConfig)).toEqual({ state, events: [], errors: [] });
  });

  it('should turn a robot at home to its home direction', () => {
    const robot = createRobot({ position: { x: 4, y: 5 }, direction: 'UP' });
    const result = orchestrate(parkingState(robot), shortConfig);
    expect(result.state.routes).toEqual([
      createRoute(robot.id, [
        { tick: 1, action: 'TURN_RIGHT', position: robot.position, direction: 'RIGHT' },
      ]),
    ]);
    expect(result.state.robots[0].status).toBe('idle');
    expect(result.errors).toEqual([]);
  });

  it('should preserve an existing home route', () => {
    const robot = createRobot();
    const first = orchestrate(parkingState(robot), shortConfig);
    expect(first.state.routes).toHaveLength(1);
    const second = orchestrate(first.state, shortConfig);
    expect(second.state.routes[0]).toBe(first.state.routes[0]);
    expect(second).toEqual({ state: first.state, events: [], errors: [] });
  });

  it.each(['busy', 'fault', 'waiting'] as const)('should not park a %s robot', (status) => {
    const robot =
      status === 'waiting'
        ? createRobot({
            status,
            waitingReason: 'BLOCKED',
          })
        : createRobot({ status });
    const state = parkingState(robot);
    expect(orchestrate(state, shortConfig)).toEqual({ state, events: [], errors: [] });
  });

  it('should skip a robot without configuration', () => {
    const state = parkingState(createRobot(), { robotConfigs: [] });
    expect(orchestrate(state, shortConfig)).toEqual({ state, events: [], errors: [] });
  });

  it('should keep a robot idle when home is statically unreachable', () => {
    const robot = createRobot({ position: { x: 0, y: 0 } });
    const state = parkingState(robot, {
      grid: { width: 3, height: 1, obstacles: [{ x: 1, y: 0 }], stations: [] },
      robotConfigs: [homeConfig(robot, { x: 2, y: 0 })],
    });
    expect(orchestrate(state, shortConfig)).toEqual({ state, events: [], errors: [] });
  });

  it('should keep a robot idle when its home is occupied', () => {
    const robot = createRobot();
    const blocker = createRobot({ id: 'blocker', position: { x: 4, y: 5 }, status: 'fault' });
    const state = parkingState(robot, { robots: [robot, blocker] });
    expect(orchestrate(state, shortConfig)).toEqual({ state, events: [], errors: [] });
  });

  it('should keep a robot idle when the home search limit is reached', () => {
    const state = parkingState();
    expect(orchestrate(state, { maxSearchTicks: 1 })).toEqual({ state, events: [], errors: [] });
  });

  it('should retry parking after the blocking robot leaves', () => {
    const robot = createRobot();
    const blocker = createRobot({ id: 'blocker', position: { x: 4, y: 5 }, status: 'fault' });
    const first = orchestrate(parkingState(robot, { robots: [robot, blocker] }), shortConfig);
    expect(first.state.routes).toEqual([]);
    // Supply a later snapshot in which the other robot no longer occupies home.
    const nextState: SimulationState = {
      ...first.state,
      tick: 3,
      robots: [
        robot,
        {
          ...blocker,
          position: { x: 4, y: 6 },
          status: 'idle',
          waitingReason: undefined,
        },
      ],
    };
    const second = orchestrate(nextState, shortConfig);
    expect(second.state.routes).toHaveLength(1);
    expect(second.state.routes[0].startTick).toBe(3);
    expect(second.state.routes[0].steps[1].position).toEqual({ x: 4, y: 5 });
    expect(second.state.robots[0].status).toBe('idle');
    expect(second.errors).toEqual([]);
  });

  it('should replace a planned home route when a task arrives', () => {
    const robot = createRobot();
    const first = orchestrate(parkingState(robot), shortConfig);
    expect(first.state.routes).toHaveLength(1);
    const task = createTask();
    const second = orchestrate({ ...first.state, tasks: [task] }, shortConfig);
    expect(second.state.tasks[0]).toMatchObject({
      status: 'in_progress',
      robotId: robot.id,
      phase: 'TO_PICKUP',
    });
    expect(second.state.robots[0].status).toBe('busy');
    expect(second.state.routes).toHaveLength(1);
    expect(second.state.routes[0].steps).toHaveLength(3);
    expect(second.state.routes[0].steps[2].position).toEqual({ x: 5, y: 5 });
    expect(second.events).toEqual([{ type: 'TASK_ASSIGNED', taskId: task.id, robotId: robot.id }]);
    expect(second.errors).toEqual([]);
  });

  it('should account for earlier home routes when planning another robot', () => {
    const a = createRobot({ id: 'a', position: { x: 1, y: 0 } });
    const b = createRobot({ id: 'b', position: { x: 4, y: 0 }, direction: 'LEFT' });
    const state = createState({
      grid: { width: 5, height: 1, obstacles: [], stations: [] },
      robots: [a, b],
      robotConfigs: [homeConfig(a, { x: 2, y: 0 }), homeConfig(b, { x: 0, y: 0 }, 'LEFT')],
    });
    const result = orchestrate(state, shortConfig);
    expect(result.state.routes).toEqual([
      createRoute(a.id, [
        { tick: 1, action: 'FORWARD', position: { x: 2, y: 0 }, direction: 'RIGHT' },
      ]),
    ]);
    expect(result.state.robots.map((robot) => robot.status)).toEqual(['idle', 'idle']);
    expect(result.errors).toEqual([]);
  });

  it('should plan an active task route before a competing home route', () => {
    const a = createRobot({ id: 'a', position: { x: 0, y: 0 } });
    const b = createRobot({ id: 'b', position: { x: 4, y: 0 }, direction: 'LEFT', status: 'busy' });
    const state = createState({
      grid: {
        width: 5,
        height: 1,
        obstacles: [],
        stations: [
          { id: 'pickup-1', serviceCells: [{ x: 2, y: 0 }] },
          { id: 'delivery-1', serviceCells: [{ x: 4, y: 0 }] },
        ],
      },
      robots: [a, b],
      robotConfigs: [homeConfig(a, { x: 3, y: 0 }), homeConfig(b, { x: 4, y: 0 }, 'LEFT')],
      tasks: [createActiveTask(b.id)],
    });
    const result = orchestrate(state, shortConfig);
    expect(result.state.routes).toHaveLength(1);
    expect(result.state.routes[0].robotId).toBe(b.id);
    expect(result.state.routes[0].steps[1].position).toEqual({ x: 2, y: 0 });
    expect(result.state.robots[0].status).toBe('idle');
    expect(result.state.tasks).toEqual(state.tasks);
    expect(result.errors).toEqual([]);
  });

  it('should not mutate the original state when parking', () => {
    const state = parkingState();
    const original = structuredClone(state);
    const result = orchestrate(state, shortConfig);
    expect(result.state.routes).toHaveLength(1);
    expect(state).toEqual(original);
  });

  it('should plan home routes without advancing the simulation tick', () => {
    const state = parkingState(createRobot(), { tick: 10 });
    const result = orchestrate(state, shortConfig);
    expect(result.state.tick).toBe(10);
    expect(result.state.routes[0].startTick).toBe(10);
    expect(result.state.routes[0].steps[0].tick).toBe(11);
    expect(result.errors).toEqual([]);
  });
});

describe('orchestrate safety', () => {
  const safetyConfig: OrchestratorConfig = {
    maxSearchTicks: 20,
  };

  function forwardRoute(robot: RobotState, distance: number, startTick = 0): RobotRoute {
    const offsets = {
      UP: { x: 0, y: -1 },
      RIGHT: { x: 1, y: 0 },
      DOWN: { x: 0, y: 1 },
      LEFT: { x: -1, y: 0 },
    };

    const offset = offsets[robot.direction];

    return createRoute(
      robot.id,
      Array.from({ length: distance }, (_, index) => ({
        tick: startTick + index + 1,
        action: 'FORWARD' as const,
        position: {
          x: robot.position.x + offset.x * (index + 1),
          y: robot.position.y + offset.y * (index + 1),
        },
        direction: robot.direction,
      })),
      startTick,
    );
  }

  function createHomeConfig(
    robot: RobotState,
    homePosition: RobotConfig['homePosition'],
    homeDirection: RobotConfig['homeDirection'] = 'RIGHT',
  ): RobotConfig {
    return {
      id: robot.id,
      name: robot.id,
      initialPosition: robot.position,
      initialDirection: robot.direction,
      homePosition,
      homeDirection,
    };
  }

  function faultRobot(state: SimulationState, robotId: string): SimulationState {
    const result = applyCommand(state, {
      type: 'FAULT_ROBOT',
      robotId,
    });

    if (!result.success) {
      throw new Error(result.error.message);
    }

    return result.state;
  }

  function createFaultScenario(phase: 'TO_PICKUP' | 'TO_DELIVERY' = 'TO_PICKUP', height = 3) {
    const robot = createRobot({
      id: 'robot-working',
      position: { x: 0, y: 0 },
      direction: 'RIGHT',
      status: 'busy',
    });

    const blocker = createRobot({
      id: 'robot-blocking',
      position: { x: 1, y: 0 },
      direction: 'RIGHT',
      status: 'idle',
    });

    const task = createActiveTask(robot.id, phase);

    const route = forwardRoute(robot, 3);

    const state = createState({
      grid: {
        width: 5,
        height,
        obstacles: [],
        stations: [
          { id: 'pickup-1', serviceCells: [{ x: 3, y: 0 }] },
          { id: 'delivery-1', serviceCells: [{ x: 3, y: 0 }] },
        ],
      },
      robots: [robot, blocker],
      tasks: [task],
      routes: [route, forwardRoute(blocker, 3)],
    });

    return {
      state: faultRobot(state, blocker.id),
      robot,
      blocker,
      task,
      route,
    };
  }

  // Active task replanning

  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
    'should replan an unsafe route in %s after another robot fails',
    (phase) => {
      const { state, robot, blocker, task, route } = createFaultScenario(phase);

      const original = structuredClone(state);

      const result = orchestrate(state, safetyConfig);

      expect(result.state.routes).toHaveLength(1);

      const newRoute = result.state.routes[0];

      expect(newRoute.robotId).toBe(robot.id);
      expect(newRoute).not.toEqual(route);
      expect(newRoute.startTick).toBe(state.tick);

      expect(newRoute.steps[newRoute.steps.length - 1].position).toEqual({ x: 3, y: 0 });

      expect(
        newRoute.steps.some(
          (step) =>
            step.position.x === blocker.position.x && step.position.y === blocker.position.y,
        ),
      ).toBe(false);

      expect(result.state.tasks).toEqual([task]);
      expect(result.state.robots[0].status).toBe('busy');
      expect(result.state.robots[0].waitingReason).toBeUndefined();
      expect(result.state.robots[1].status).toBe('fault');

      expect(result.events).toContainEqual({
        type: 'ROBOT_WAITING',
        robotId: robot.id,
        reason: 'BLOCKED',
      });

      expect(result.state.tick).toBe(state.tick);
      expect(result.errors).toEqual([]);
      expect(state).toEqual(original);
    },
  );

  it('should keep an active task waiting when no alternative route exists', () => {
    const { state, robot, task } = createFaultScenario('TO_PICKUP', 1);

    const result = orchestrate(state, safetyConfig);

    expect(result.state.routes).toEqual([]);
    expect(result.state.tasks).toEqual([task]);

    expect(result.state.robots[0]).toEqual({
      ...robot,
      status: 'waiting',
      waitingReason: 'BLOCKED',
    });

    expect(result.events).toEqual([
      {
        type: 'ROBOT_WAITING',
        robotId: robot.id,
        reason: 'BLOCKED',
      },
    ]);

    expect(result.errors).toEqual([]);
  });

  // Cascade replanning

  it('should replan multiple dependent routes after a robot fails', () => {
    const blocker = createRobot({
      id: 'blocker',
      position: { x: 2, y: 0 },
    });

    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 1, y: 0 },
      status: 'busy',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 0, y: 0 },
      status: 'busy',
    });

    const taskA = createActiveTask(robotA.id, 'TO_PICKUP', {
      id: 'task-a',
      pickupStationId: 'pickup-1',
    });

    const taskB = createActiveTask(robotB.id, 'TO_PICKUP', {
      id: 'task-b',
      pickupStationId: 'pickup-2',
    });

    const routeA = forwardRoute(robotA, 2);
    const routeB = forwardRoute(robotB, 2);

    const state = faultRobot(
      createState({
        grid: {
          width: 5,
          height: 3,
          obstacles: [],
          stations: [
            { id: 'pickup-1', serviceCells: [{ x: 3, y: 0 }] },
            { id: 'pickup-2', serviceCells: [{ x: 2, y: 2 }] },
            { id: 'delivery-1', serviceCells: [{ x: 4, y: 2 }] },
          ],
        },
        robots: [blocker, robotA, robotB],
        routes: [forwardRoute(blocker, 2), routeA, routeB],
        tasks: [taskA, taskB],
      }),
      blocker.id,
    );

    const result = orchestrate(state, safetyConfig);

    expect(result.state.routes).toHaveLength(2);

    const newRouteA = result.state.routes.find((route) => route.robotId === robotA.id);

    const newRouteB = result.state.routes.find((route) => route.robotId === robotB.id);

    expect(newRouteA).toBeDefined();
    expect(newRouteB).toBeDefined();

    expect(newRouteA).not.toEqual(routeA);
    expect(newRouteB).not.toEqual(routeB);

    expect(newRouteA?.steps.at(-1)?.position).toEqual({
      x: 3,
      y: 0,
    });

    expect(newRouteB?.steps.at(-1)?.position).toEqual({
      x: 2,
      y: 2,
    });

    expect(result.state.tasks).toEqual([taskA, taskB]);

    expect(result.state.robots.map((robot) => robot.status)).toEqual(['fault', 'busy', 'busy']);

    expect(result.events).toContainEqual({
      type: 'ROBOT_WAITING',
      robotId: robotA.id,
      reason: 'BLOCKED',
    });

    expect(result.events).toContainEqual({
      type: 'ROBOT_WAITING',
      robotId: robotB.id,
      reason: 'BLOCKED',
    });

    expect(result.errors).toEqual([]);
  });

  it('should preserve an independent safe route during replanning', () => {
    const { state, robot, route } = createFaultScenario();

    const independentRobot = createRobot({
      id: 'independent-robot',
      position: { x: 0, y: 2 },
      direction: 'RIGHT',
    });

    const independentRoute = forwardRoute(independentRobot, 4);

    const result = orchestrate(
      {
        ...state,
        robots: [...state.robots, independentRobot],
        routes: [...state.routes, independentRoute],
      },
      safetyConfig,
    );

    expect(result.state.routes).toHaveLength(2);

    expect(result.state.routes.find((item) => item.robotId === independentRobot.id)).toBe(
      independentRoute,
    );

    expect(result.state.routes.find((item) => item.robotId === robot.id)).not.toEqual(route);

    expect(result.errors).toEqual([]);
  });

  // Home route replanning

  it.each([3, 1])('should handle an unsafe home route on a grid with height %i', (height) => {
    const robot = createRobot({
      position: { x: 0, y: 0 },
    });

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 1, y: 0 },
    });

    const homePosition = { x: 3, y: 0 };
    const oldRoute = forwardRoute(robot, 3);

    const state = faultRobot(
      createState({
        grid: {
          width: 5,
          height,
          obstacles: [],
          stations: [],
        },
        robots: [robot, blocker],
        robotConfigs: [createHomeConfig(robot, homePosition)],
        routes: [oldRoute, forwardRoute(blocker, 3)],
      }),
      blocker.id,
    );

    const result = orchestrate(state, safetyConfig);

    expect(result.state.robots[0].status).toBe('idle');
    expect(result.state.tasks).toEqual([]);

    expect(result.events).toContainEqual({
      type: 'ROUTE_CANCELLED',
      robotId: robot.id,
    });

    if (height === 1) {
      expect(result.state.routes).toEqual([]);
    } else {
      expect(result.state.routes).toHaveLength(1);

      const newRoute = result.state.routes[0];

      expect(newRoute).not.toEqual(oldRoute);

      expect(newRoute.steps.at(-1)).toMatchObject({
        position: homePosition,
        direction: 'RIGHT',
      });

      expect(
        newRoute.steps.some(
          (step) =>
            step.position.x === blocker.position.x && step.position.y === blocker.position.y,
        ),
      ).toBe(false);
    }

    expect(result.errors).toEqual([]);
  });

  // Recovery after a fault

  it('should resume a waiting robot after the restored robot clears the path', () => {
    const { state, robot, blocker, task } = createFaultScenario('TO_PICKUP', 1);

    const first = orchestrate(
      {
        ...state,
        robotConfigs: [createHomeConfig(blocker, { x: 4, y: 0 })],
      },
      safetyConfig,
    );

    expect(first.state.robots[0].status).toBe('waiting');
    expect(first.state.routes).toEqual([]);

    const restored = applyCommand(first.state, {
      type: 'RESTORE_ROBOT',
      robotId: blocker.id,
    });

    expect(restored.success).toBe(true);

    if (!restored.success) {
      throw new Error(restored.error.message);
    }

    const second = orchestrate(restored.state, safetyConfig);

    expect(second.state.routes).toHaveLength(1);
    expect(second.state.routes[0].robotId).toBe(blocker.id);

    expect(second.state.robots[0].status).toBe('waiting');
    expect(second.errors).toEqual([]);

    const tickResult = tick(second.state);

    expect(tickResult.success).toBe(true);

    if (!tickResult.success) {
      throw new Error(tickResult.error.message);
    }

    const third = orchestrate(tickResult.state, safetyConfig);

    expect(third.state.robots[0].status).toBe('busy');
    expect(third.state.robots[0].waitingReason).toBeUndefined();

    expect(third.state.tasks).toEqual([task]);

    expect(third.state.routes.find((route) => route.robotId === robot.id)).toBeDefined();

    expect(third.errors).toEqual([]);
  });

  // Final safety check

  it('should cancel a dependent route after a zero-step task assignment', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 0, y: 0 },
      direction: 'RIGHT',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 0, y: 2 },
      direction: 'UP',
      status: 'busy',
    });

    const taskA = createTask({
      id: 'task-a',
      pickupStationId: 'pickup-1',
    });

    const taskB = createActiveTask(robotB.id, 'TO_PICKUP', {
      id: 'task-b',
      pickupStationId: 'pickup-2',
    });

    const state = createState({
      grid: {
        width: 3,
        height: 3,
        obstacles: [],
        stations: [
          { id: 'pickup-1', serviceCells: [{ x: 0, y: 0 }] },
          { id: 'pickup-2', serviceCells: [{ x: 0, y: 0 }] },
          { id: 'delivery-1', serviceCells: [{ x: 2, y: 2 }] },
        ],
      },
      robots: [robotA, robotB],
      tasks: [taskA, taskB],
      routes: [forwardRoute(robotA, 2), forwardRoute(robotB, 2)],
    });

    const result = orchestrate(state, {
      maxSearchTicks: 1,
    });

    expect(result.state.tasks[0]).toMatchObject({
      status: 'in_progress',
      robotId: robotA.id,
      phase: 'TO_PICKUP',
    });

    expect(result.state.tasks[1]).toEqual(taskB);

    expect(result.state.routes).toEqual([]);

    expect(result.state.robots[0].status).toBe('busy');

    expect(result.state.robots[1]).toEqual({
      ...robotB,
      status: 'waiting',
      waitingReason: 'BLOCKED',
    });

    expect(result.events).toContainEqual({
      type: 'TASK_ASSIGNED',
      taskId: taskA.id,
      robotId: robotA.id,
    });

    expect(result.events).toContainEqual({
      type: 'ROBOT_WAITING',
      robotId: robotB.id,
      reason: 'BLOCKED',
    });

    expect(result.errors).toEqual([]);
  });

  // Simulation integration

  it('should execute the next simulation tick safely after replanning', () => {
    const { state, robot, blocker, task } = createFaultScenario();

    const result = orchestrate(state, safetyConfig);

    expect(result.errors).toEqual([]);
    expect(result.state.tick).toBe(state.tick);
    expect(result.state.routes).toHaveLength(1);

    const firstStep = result.state.routes[0].steps[0];

    const tickResult = tick(result.state);

    expect(tickResult.success).toBe(true);

    if (!tickResult.success) {
      throw new Error(tickResult.error.message);
    }

    expect(tickResult.state.tick).toBe(state.tick + 1);

    expect(tickResult.state.robots.find((item) => item.id === robot.id)).toMatchObject({
      position: firstStep.position,
      direction: firstStep.direction,
      status: 'busy',
    });

    expect(tickResult.state.robots.find((item) => item.id === blocker.id)).toMatchObject({
      position: blocker.position,
      status: 'fault',
    });

    expect(tickResult.state.tasks).toEqual([task]);
  });
});
