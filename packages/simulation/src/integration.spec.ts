// These tests construct prepared states/service-cell graphs directly, not physical input maps.
// Station positions are metadata here; createSimulation tests cover physical geometry.
import { describe, it, expect } from 'vitest';

import { applyCommand, tick } from './core';
import { orchestrate } from './orchestrator/orchestrator';

import type { SimulationState, SimulationCommand, SimulationEvent } from './core';

import type { RobotConfig, RobotState, Position, Task } from './contracts';

import type { OrchestratorConfig } from './orchestrator/types';

const config: OrchestratorConfig = {
  maxSearchTicks: 30,
};

function createRobotConfig(
  id: string,
  position: Position,
  direction: RobotConfig['initialDirection'] = 'RIGHT',
): RobotConfig {
  return {
    id,
    name: id,
    initialPosition: position,
    initialDirection: direction,
    homePosition: position,
    homeDirection: direction,
  };
}

function createRobot(config: RobotConfig): RobotState {
  return {
    id: config.id,
    position: config.initialPosition,
    direction: config.initialDirection,
    status: 'idle',
  };
}

function createTask(
  id = 'task-1',
  pickupStationId = 'pickup-1',
  deliveryStationId = 'delivery-1',
): Extract<Task, { status: 'queued' }> {
  return {
    id,
    pickupStationId,
    deliveryStationId,
    status: 'queued',
  };
}

function createState(overrides: Partial<SimulationState> = {}): SimulationState {
  const robotConfig = createRobotConfig('robot-1', { x: 0, y: 1 });

  return {
    tick: 0,
    config: {
      cargoHandlingTicks: 2,
      maxSearchTicks: 100,
    },
    grid: {
      width: 7,
      height: 5,
      obstacles: [],
      stations: [
        {
          id: 'pickup-1',
          position: { x: 2, y: 0 },
          serviceCells: [{ x: 2, y: 1 }],
        },
        {
          id: 'delivery-1',
          position: { x: 5, y: 0 },
          serviceCells: [{ x: 5, y: 1 }],
        },
        {
          id: 'pickup-2',
          position: { x: 5, y: 2 },
          serviceCells: [{ x: 5, y: 3 }],
        },
        {
          id: 'delivery-2',
          position: { x: 2, y: 2 },
          serviceCells: [{ x: 2, y: 3 }],
        },
      ],
    },
    robotConfigs: [robotConfig],
    robots: [createRobot(robotConfig)],
    routes: [],
    tasks: [],
    ...overrides,
  };
}

function executeCommand(state: SimulationState, command: SimulationCommand): SimulationState {
  const result = applyCommand(state, command);

  if (!result.success) {
    throw new Error(result.error.message);
  }

  return result.state;
}

function runCycle(state: SimulationState) {
  const planned = orchestrate(state, config);

  expect(planned.errors).toEqual([]);

  const result = tick(planned.state);

  if (!result.success) {
    throw new Error(`Tick ${state.tick + 1}: ${result.error.message}`);
  }

  expect(result.state.tick).toBe(state.tick + 1);

  return {
    state: result.state,
    events: [...planned.events, ...result.events],
  };
}

function runUntil(
  initialState: SimulationState,
  condition: (state: SimulationState) => boolean,
  maxTicks = 150,
) {
  let state = initialState;
  const events: SimulationEvent[] = [];

  for (let i = 0; i < maxTicks; i++) {
    if (condition(state)) {
      return { state, events };
    }

    const result = runCycle(state);

    state = result.state;
    events.push(...result.events);
  }

  if (condition(state)) {
    return { state, events };
  }

  throw new Error(`Condition was not reached within ${maxTicks} ticks`);
}

function isTaskCompleted(state: SimulationState, taskId: string): boolean {
  return state.tasks.some((task) => task.id === taskId && task.status === 'completed');
}

function isRobotParked(state: SimulationState, robotId: string): boolean {
  const robot = state.robots.find((item) => item.id === robotId);

  const robotConfig = state.robotConfigs.find((item) => item.id === robotId);

  if (!robot || !robotConfig) {
    return false;
  }

  return (
    robot.status === 'idle' &&
    robot.position.x === robotConfig.homePosition.x &&
    robot.position.y === robotConfig.homePosition.y &&
    robot.direction === robotConfig.homeDirection &&
    !state.routes.some((route) => route.robotId === robotId)
  );
}

describe('simulation integration', () => {
  // Complete task lifecycle

  it('should complete the entire task lifecycle', () => {
    const task = createTask();

    const initial = createState({
      tasks: [task],
    });

    const original = structuredClone(initial);

    const result = runUntil(initial, (state) => isTaskCompleted(state, task.id));

    expect(result.state.tasks[0]).toMatchObject({
      id: task.id,
      status: 'completed',
      robotId: 'robot-1',
    });

    expect(result.state.robots[0]).toMatchObject({
      position: { x: 5, y: 1 },
      status: 'idle',
    });

    const taskEvents = result.events
      .filter((event) => 'taskId' in event && event.taskId === task.id)
      .map((event) => event.type);

    expect(taskEvents).toEqual([
      'TASK_ASSIGNED',
      'LOADING_STARTED',
      'LOADING_COMPLETED',
      'UNLOADING_STARTED',
      'TASK_COMPLETED',
    ]);

    expect(initial).toEqual(original);
  });

  // Return home

  it('should return home after completing a task', () => {
    const task = createTask();

    const result = runUntil(
      createState({ tasks: [task] }),
      (state) => isTaskCompleted(state, task.id) && isRobotParked(state, 'robot-1'),
    );

    expect(result.state.robots[0]).toMatchObject({
      position: { x: 0, y: 1 },
      direction: 'RIGHT',
      status: 'idle',
    });

    expect(result.state.routes).toEqual([]);
  });

  // Sequential tasks

  it('should complete multiple tasks sequentially', () => {
    const tasks = [createTask('task-1'), createTask('task-2'), createTask('task-3')];

    const result = runUntil(createState({ tasks }), (state) =>
      tasks.every((task) => isTaskCompleted(state, task.id)),
    );

    expect(result.state.tasks.map((task) => task.status)).toEqual([
      'completed',
      'completed',
      'completed',
    ]);

    expect(result.state.tasks.map((task) => task.robotId)).toEqual([
      'robot-1',
      'robot-1',
      'robot-1',
    ]);

    const assignments = result.events.filter((event) => event.type === 'TASK_ASSIGNED');

    expect(assignments).toEqual([
      {
        type: 'TASK_ASSIGNED',
        taskId: 'task-1',
        robotId: 'robot-1',
      },
      {
        type: 'TASK_ASSIGNED',
        taskId: 'task-2',
        robotId: 'robot-1',
      },
      {
        type: 'TASK_ASSIGNED',
        taskId: 'task-3',
        robotId: 'robot-1',
      },
    ]);
  });

  // Parallel tasks

  it('should complete tasks in parallel using multiple robots', () => {
    const robotConfigs = [
      createRobotConfig('robot-1', { x: 0, y: 1 }),
      createRobotConfig('robot-2', { x: 6, y: 3 }, 'LEFT'),
    ];

    const tasks = [createTask('task-1'), createTask('task-2', 'pickup-2', 'delivery-2')];

    const initial = createState({
      robotConfigs,
      robots: robotConfigs.map(createRobot),
      tasks,
    });

    const first = runCycle(initial);

    expect(first.state.tasks.map((task) => task.status)).toEqual(['in_progress', 'in_progress']);

    expect(first.state.tasks.map((task) => task.robotId)).toEqual(['robot-1', 'robot-2']);

    const result = runUntil(first.state, (state) =>
      tasks.every((task) => isTaskCompleted(state, task.id)),
    );

    expect(result.state.tasks.map((task) => task.status)).toEqual(['completed', 'completed']);
  });

  // Dynamic task creation

  it('should accept a new task while simulation is running', () => {
    const taskA = createTask('task-a');
    const taskB = createTask('task-b');

    const first = runCycle(createState({ tasks: [taskA] }));

    expect(first.state.tasks[0].status).toBe('in_progress');

    const updated = executeCommand(first.state, {
      type: 'CREATE_TASK',
      task: taskB,
    });

    expect(updated.tick).toBe(first.state.tick);
    expect(updated.tasks[1]).toEqual(taskB);

    const result = runUntil(
      updated,
      (state) => isTaskCompleted(state, taskA.id) && isTaskCompleted(state, taskB.id),
    );

    expect(result.state.tasks.map((task) => task.status)).toEqual(['completed', 'completed']);
  });

  // Task assignment while returning home

  it('should accept a new task while returning home', () => {
    const taskA = createTask('task-a');
    const taskB = createTask('task-b');

    const completed = runUntil(createState({ tasks: [taskA] }), (state) =>
      isTaskCompleted(state, taskA.id),
    );

    const returning = runCycle(completed.state);

    expect(returning.state.robots[0].status).toBe('idle');

    expect(returning.state.routes).toHaveLength(1);

    const homeRoute = returning.state.routes[0];

    const updated = executeCommand(returning.state, {
      type: 'CREATE_TASK',
      task: taskB,
    });

    const assigned = runCycle(updated);

    expect(assigned.state.tasks[1]).toMatchObject({
      id: taskB.id,
      status: 'in_progress',
      robotId: 'robot-1',
    });

    expect(assigned.state.robots[0].status).toBe('busy');

    expect(assigned.state.routes).toHaveLength(1);
    expect(assigned.state.routes[0]).not.toEqual(homeRoute);

    const result = runUntil(assigned.state, (state) => isTaskCompleted(state, taskB.id));

    expect(result.state.tasks[1].status).toBe('completed');
  });

  // Fault and recovery in every task phase

  it.each(['TO_PICKUP', 'LOADING', 'TO_DELIVERY', 'UNLOADING'] as const)(
    'should recover from a fault during %s',
    (phase) => {
      const task = createTask();

      const reached = runUntil(createState({ tasks: [task] }), (state) =>
        state.tasks.some(
          (item) => item.id === task.id && item.status === 'in_progress' && item.phase === phase,
        ),
      );

      const robotBeforeFault = reached.state.robots[0];
      const taskBeforeFault = reached.state.tasks[0];

      const shouldRequeue = phase === 'TO_PICKUP' || phase === 'LOADING';

      const expectedTask = shouldRequeue
        ? {
            id: task.id,
            pickupStationId: task.pickupStationId,
            deliveryStationId: task.deliveryStationId,
            status: 'queued',
          }
        : taskBeforeFault;

      let state = executeCommand(reached.state, {
        type: 'FAULT_ROBOT',
        robotId: robotBeforeFault.id,
      });

      expect(state.robots[0].status).toBe('fault');
      expect(state.routes).toEqual([]);
      expect(state.tasks[0]).toEqual(expectedTask);

      // Keep the robot faulty for three ticks.

      for (let i = 0; i < 3; i++) {
        state = runCycle(state).state;

        expect(state.robots[0]).toMatchObject({
          position: robotBeforeFault.position,
          direction: robotBeforeFault.direction,
          status: 'fault',
        });

        expect(state.tasks[0]).toEqual(expectedTask);
        expect(state.routes).toEqual([]);
      }

      state = executeCommand(state, {
        type: 'RESTORE_ROBOT',
        robotId: robotBeforeFault.id,
      });

      expect(state.tasks[0]).toEqual(expectedTask);

      expect(state.robots[0].status).toBe(
        shouldRequeue ? 'idle' : phase === 'UNLOADING' ? 'busy' : 'waiting',
      );

      expect(state.routes).toEqual([]);

      const result = runUntil(state, (current) => isTaskCompleted(current, task.id));

      expect(result.state.tasks[0]).toMatchObject({
        id: task.id,
        status: 'completed',
        robotId: robotBeforeFault.id,
      });

      expect(result.state.robots[0].status).toBe('idle');
    },
  );

  // Independent robot operation

  it('should continue operating other robots while one robot is faulty', () => {
    const robotConfigs = [
      createRobotConfig('robot-1', { x: 0, y: 1 }),
      createRobotConfig('robot-2', { x: 6, y: 3 }, 'LEFT'),
    ];

    const tasks = [createTask('task-1'), createTask('task-2', 'pickup-2', 'delivery-2')];

    const first = runCycle(
      createState({
        robotConfigs,
        robots: robotConfigs.map(createRobot),
        tasks,
      }),
    );

    const failed = executeCommand(first.state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    const frozenRobot = failed.robots[0];

    expect(failed.tasks.find((task) => task.id === 'task-1')).toEqual({
      id: 'task-1',
      pickupStationId: tasks[0].pickupStationId,
      deliveryStationId: tasks[0].deliveryStationId,
      status: 'queued',
    });

    const result = runUntil(failed, (state) => isTaskCompleted(state, 'task-2'));

    expect(result.state.robots[0]).toEqual(frozenRobot);
    expect(result.state.robots[0].status).toBe('fault');

    expect(result.state.tasks.find((task) => task.id === 'task-2')?.status).toBe('completed');

    const restored = executeCommand(result.state, {
      type: 'RESTORE_ROBOT',
      robotId: 'robot-1',
    });

    expect(restored.robots[0].status).toBe('idle');

    const completed = runUntil(restored, (state) => isTaskCompleted(state, 'task-1'));

    expect(completed.state.tasks.map((task) => task.status)).toEqual(['completed', 'completed']);
  });
  it('should reassign a requeued task to another robot', () => {
    const robotConfigs = [
      createRobotConfig('robot-1', { x: 0, y: 1 }, 'RIGHT'),
      createRobotConfig('robot-2', { x: 0, y: 3 }, 'RIGHT'),
    ];

    const task = createTask();

    const initial = createState({
      grid: {
        width: 7,
        height: 5,
        obstacles: [],
        stations: [
          {
            id: task.pickupStationId,
            position: { x: 3, y: 0 },
            serviceCells: [{ x: 3, y: 1 }],
          },
          {
            id: task.deliveryStationId,
            position: { x: 5, y: 0 },
            serviceCells: [{ x: 5, y: 1 }],
          },
        ],
      },
      robotConfigs,
      robots: robotConfigs.map(createRobot),
      tasks: [task],
    });

    const first = runCycle(initial);

    expect(first.state.tasks[0]).toMatchObject({
      status: 'in_progress',
      phase: 'TO_PICKUP',
      robotId: 'robot-1',
    });

    const failed = executeCommand(first.state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    const frozenRobot = failed.robots[0];

    expect(failed.tasks[0].status).toBe('queued');
    expect(failed.tasks[0].robotId).toBeUndefined();

    const reassigned = runUntil(failed, (state) =>
      state.tasks.some(
        (item) =>
          item.id === task.id && item.status === 'in_progress' && item.robotId === 'robot-2',
      ),
    );

    expect(reassigned.state.robots[0]).toEqual(frozenRobot);
    expect(reassigned.state.robots[0].status).toBe('fault');

    const completed = runUntil(reassigned.state, (state) => isTaskCompleted(state, task.id));

    expect(completed.state.tasks[0]).toMatchObject({
      id: task.id,
      status: 'completed',
      robotId: 'robot-2',
    });

    expect(completed.state.robots[0]).toEqual(frozenRobot);
  });
  it('should prioritize an existing queued task over a requeued task', () => {
    const taskA = createTask('task-a');
    const taskB = createTask('task-b');

    const initial = createState({
      tasks: [taskA, taskB],
    });

    const first = runCycle(initial);

    expect(first.state.tasks[0]).toMatchObject({
      id: taskA.id,
      status: 'in_progress',
      phase: 'TO_PICKUP',
      robotId: 'robot-1',
    });

    expect(first.state.tasks[1].status).toBe('queued');

    const failed = executeCommand(first.state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    expect(failed.tasks.map((task) => task.id)).toEqual([taskB.id, taskA.id]);

    expect(failed.tasks.every((task) => task.status === 'queued')).toBe(true);

    const restored = executeCommand(failed, {
      type: 'RESTORE_ROBOT',
      robotId: 'robot-1',
    });

    expect(restored.robots[0].status).toBe('idle');

    const assigned = runCycle(restored);

    expect(assigned.state.tasks[0]).toMatchObject({
      id: taskB.id,
      status: 'in_progress',
      robotId: 'robot-1',
    });

    expect(assigned.state.tasks[1]).toMatchObject({
      id: taskA.id,
      status: 'queued',
    });

    const completed = runUntil(
      assigned.state,
      (state) => isTaskCompleted(state, taskA.id) && isTaskCompleted(state, taskB.id),
    );

    expect(completed.state.tasks.map((task) => task.status)).toEqual(['completed', 'completed']);
  });
  // Intersecting routes

  it('should complete intersecting routes without collisions', () => {
    const robotConfigs = [
      createRobotConfig('robot-1', { x: 0, y: 2 }, 'RIGHT'),
      createRobotConfig('robot-2', { x: 2, y: 0 }, 'DOWN'),
    ];

    const tasks = [createTask('task-1'), createTask('task-2', 'pickup-2', 'delivery-2')];

    const initial = createState({
      grid: {
        width: 5,
        height: 5,
        obstacles: [],
        stations: [
          {
            id: 'pickup-1',
            position: { x: 4, y: 1 },
            serviceCells: [{ x: 4, y: 2 }],
          },
          {
            id: 'delivery-1',
            position: { x: 4, y: 3 },
            serviceCells: [{ x: 4, y: 4 }],
          },
          {
            id: 'pickup-2',
            position: { x: 2, y: 3 },
            serviceCells: [{ x: 2, y: 4 }],
          },
          {
            id: 'delivery-2',
            position: { x: 0, y: 3 },
            serviceCells: [{ x: 0, y: 4 }],
          },
        ],
      },
      robotConfigs,
      robots: robotConfigs.map(createRobot),
      tasks,
    });

    const first = orchestrate(initial, config);

    expect(first.errors).toEqual([]);
    expect(first.state.routes).toHaveLength(2);

    const result = runUntil(first.state, (state) =>
      tasks.every((task) => isTaskCompleted(state, task.id)),
    );

    expect(result.state.tasks.map((task) => task.status)).toEqual(['completed', 'completed']);

    expect(result.state.robots.map((robot) => robot.status)).toEqual(['idle', 'idle']);
  });
});
