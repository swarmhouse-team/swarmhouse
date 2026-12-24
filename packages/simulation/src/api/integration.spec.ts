import { describe, it, expect } from 'vitest';

import { createSimulation, dispatch, step } from '../index';

import type {
  RobotConfig,
  SimulationInitConfig,
  SimulationState,
  SimulationEvent,
  TaskPhase,
  ApiCommand,
} from '../index';

function createRobotConfig(overrides: Partial<RobotConfig> = {}): RobotConfig {
  return {
    id: 'robot-1',
    name: 'Robot 1',
    initialPosition: { x: 1, y: 1 },
    initialDirection: 'RIGHT',
    homePosition: { x: 1, y: 1 },
    homeDirection: 'RIGHT',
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
      stations: [
        {
          id: 'station-1',
          serviceCells: [{ x: 4, y: 1 }],
        },
        {
          id: 'station-2',
          serviceCells: [{ x: 7, y: 1 }],
        },
      ],
    },
    robotConfigs: [createRobotConfig()],
    ...overrides,
  };
}

function initialize(config: SimulationInitConfig = createInitConfig()): SimulationState {
  const result = createSimulation(config);

  if (!result.success) {
    throw new Error(`Initialization failed: ${JSON.stringify(result.errors)}`);
  }

  return result.state;
}

function dispatchWithEvents(state: SimulationState, command: ApiCommand) {
  const result = dispatch(state, command);

  if (!result.success) {
    throw new Error(`Dispatch failed: ${JSON.stringify(result)}`);
  }

  return result;
}

function dispatchCommand(state: SimulationState, command: ApiCommand): SimulationState {
  return dispatchWithEvents(state, command).state;
}

function createTask(
  state: SimulationState,
  id = 'task-1',
  pickupStationId = 'station-1',
  deliveryStationId = 'station-2',
): SimulationState {
  return dispatchCommand(state, {
    type: 'CREATE_TASK',
    task: {
      id,
      pickupStationId,
      deliveryStationId,
    },
  });
}

function getTask(state: SimulationState, taskId = 'task-1') {
  const task = state.tasks.find((item) => item.id === taskId);

  if (!task) {
    throw new Error(`Task ${taskId} not found`);
  }

  return task;
}

function getRobot(state: SimulationState, robotId = 'robot-1') {
  const robot = state.robots.find((item) => item.id === robotId);

  if (!robot) {
    throw new Error(`Robot ${robotId} not found`);
  }

  return robot;
}

function isTaskCompleted(state: SimulationState, taskId = 'task-1'): boolean {
  return getTask(state, taskId).status === 'completed';
}

function isTaskInPhase(state: SimulationState, phase: TaskPhase, taskId = 'task-1'): boolean {
  const task = getTask(state, taskId);

  return task.status === 'in_progress' && task.phase === phase;
}

function isRobotHome(state: SimulationState, robotId = 'robot-1'): boolean {
  const robot = getRobot(state, robotId);

  const config = state.robotConfigs.find((item) => item.id === robotId);

  if (!config) {
    throw new Error(`Robot config ${robotId} not found`);
  }

  return (
    robot.position.x === config.homePosition.x &&
    robot.position.y === config.homePosition.y &&
    robot.direction === config.homeDirection &&
    robot.status === 'idle' &&
    !state.routes.some((route) => route.robotId === robotId)
  );
}

function advanceOne(state: SimulationState): {
  state: SimulationState;
  events: readonly SimulationEvent[];
} {
  const result = step(state);

  if (!result.success) {
    throw new Error(`Step failed at tick ${state.tick}: ${JSON.stringify(result)}`);
  }

  expect(result.state.tick).toBe(state.tick + 1);

  return result;
}

function advanceTicks(
  state: SimulationState,
  ticks: number,
): {
  state: SimulationState;
  events: readonly SimulationEvent[];
} {
  let nextState = state;
  const events: SimulationEvent[] = [];

  for (let i = 0; i < ticks; i++) {
    const result = advanceOne(nextState);

    nextState = result.state;
    events.push(...result.events);
  }

  return {
    state: nextState,
    events,
  };
}

function advanceUntil(
  state: SimulationState,
  condition: (state: SimulationState) => boolean,
  maxTicks = 100,
): {
  state: SimulationState;
  events: readonly SimulationEvent[];
} {
  let nextState = state;
  const events: SimulationEvent[] = [];

  for (let i = 0; i <= maxTicks; i++) {
    if (condition(nextState)) {
      return {
        state: nextState,
        events,
      };
    }

    if (i === maxTicks) {
      break;
    }

    const result = advanceOne(nextState);

    nextState = result.state;
    events.push(...result.events);
  }

  throw new Error(
    `Condition was not reached within ${maxTicks} ticks. ` +
      `Current tick: ${nextState.tick}. ` +
      `Robots: ${JSON.stringify(nextState.robots)}. ` +
      `Tasks: ${JSON.stringify(nextState.tasks)}`,
  );
}

function expectSafeState(state: SimulationState): void {
  const occupiedPositions = new Set<string>();

  for (const robot of state.robots) {
    const { x, y } = robot.position;

    // Grid boundaries
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);

    expect(x).toBeLessThan(state.grid.width);
    expect(y).toBeLessThan(state.grid.height);

    // Static obstacles
    expect(state.grid.obstacles.some((obstacle) => obstacle.x === x && obstacle.y === y)).toBe(
      false,
    );

    // Vertex collisions
    const key = `${x},${y}`;

    expect(occupiedPositions.has(key)).toBe(false);

    occupiedPositions.add(key);
  }

  // A robot cannot have multiple active tasks
  const assignedRobots = new Set<string>();

  for (const task of state.tasks) {
    if (task.status !== 'in_progress') {
      continue;
    }

    expect(assignedRobots.has(task.robotId)).toBe(false);

    assignedRobots.add(task.robotId);
  }
}

function expectNoEdgeCollisions(previous: SimulationState, current: SimulationState): void {
  for (let i = 0; i < previous.robots.length; i++) {
    for (let j = i + 1; j < previous.robots.length; j++) {
      const firstBefore = previous.robots[i];
      const secondBefore = previous.robots[j];

      const firstAfter = getRobot(current, firstBefore.id);
      const secondAfter = getRobot(current, secondBefore.id);

      const swapped =
        firstBefore.position.x === secondAfter.position.x &&
        firstBefore.position.y === secondAfter.position.y &&
        secondBefore.position.x === firstAfter.position.x &&
        secondBefore.position.y === firstAfter.position.y;

      expect(swapped).toBe(false);
    }
  }
}

describe('Simulation integration', () => {
  // 1. Full task lifecycle

  it('should complete the full task lifecycle', () => {
    let state = initialize();

    const created = dispatchWithEvents(state, {
      type: 'CREATE_TASK',
      task: {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
      },
    });
    state = created.state;

    expect(state.tick).toBe(0);
    expect(getTask(state).status).toBe('in_progress');

    const phases = new Set<TaskPhase>();

    const result = advanceUntil(state, (currentState) => {
      const task = getTask(currentState);

      if (task.status === 'in_progress') {
        phases.add(task.phase);
      }

      return task.status === 'completed';
    });

    expect([...phases]).toEqual(['TO_PICKUP', 'LOADING', 'TO_DELIVERY', 'UNLOADING']);

    expect(getTask(result.state).status).toBe('completed');

    expect(getRobot(result.state).status).toBe('idle');

    expect(getRobot(result.state).position).toEqual({
      x: 7,
      y: 1,
    });

    expect(result.state.routes).toEqual([]);

    const taskEvents = [...created.events, ...result.events]
      .filter((event) => 'taskId' in event && event.taskId === 'task-1')
      .map((event) => event.type);

    expect(taskEvents).toEqual([
      'TASK_CREATED',
      'TASK_ASSIGNED',
      'LOADING_STARTED',
      'LOADING_COMPLETED',
      'UNLOADING_STARTED',
      'TASK_COMPLETED',
    ]);
  });

  // 2. Return home

  it('should return the robot home after completing a task', () => {
    const state = createTask(initialize());

    const completed = advanceUntil(state, (currentState) => isTaskCompleted(currentState));

    const parked = advanceUntil(completed.state, (currentState) => isRobotHome(currentState));

    expect(getRobot(parked.state)).toMatchObject({
      id: 'robot-1',
      position: { x: 1, y: 1 },
      direction: 'RIGHT',
      status: 'idle',
    });

    expect(getTask(parked.state).status).toBe('completed');

    expect(parked.state.routes).toEqual([]);

    expect(parked.state.tick).toBeGreaterThan(completed.state.tick);

    expect(parked.events).toContainEqual({
      type: 'ROUTE_COMPLETED',
      robotId: 'robot-1',
    });
  });

  // 3. Multiple tasks

  it('should complete multiple tasks sequentially', () => {
    let state = initialize();

    const created = dispatchWithEvents(state, {
      type: 'CREATE_TASK',
      task: {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
      },
    });
    state = created.state;

    state = createTask(state, 'task-2', 'station-2', 'station-1');

    state = createTask(state, 'task-3');

    const result = advanceUntil(
      state,
      (currentState) => currentState.tasks.every((task) => task.status === 'completed'),
      200,
    );

    expect(result.state.tasks).toHaveLength(3);

    const assignedTaskIds = [...created.events, ...result.events].flatMap((event) =>
      event.type === 'TASK_ASSIGNED' ? [event.taskId] : [],
    );

    const completedTaskIds = result.events.flatMap((event) =>
      event.type === 'TASK_COMPLETED' ? [event.taskId] : [],
    );

    expect(assignedTaskIds).toEqual(['task-1', 'task-2', 'task-3']);

    expect(completedTaskIds).toEqual(['task-1', 'task-2', 'task-3']);
  });

  // 4. Dynamic task creation

  it('should accept new tasks while the simulation is running', () => {
    let state = createTask(initialize());

    state = advanceOne(state).state;

    expect(getTask(state).status).toBe('in_progress');

    const currentTick = state.tick;

    state = createTask(state, 'task-2', 'station-2', 'station-1');

    expect(state.tick).toBe(currentTick);

    expect(getTask(state, 'task-2').status).toBe('queued');

    const result = advanceUntil(state, (currentState) =>
      currentState.tasks.every((task) => task.status === 'completed'),
    );

    expect(result.state.tasks).toHaveLength(2);
  });

  // 5. Task assignment while returning home

  it('should accept a new task while returning home', () => {
    let state = createTask(initialize());

    state = advanceUntil(state, (currentState) => isTaskCompleted(currentState)).state;

    state = advanceOne(state).state;

    expect(getRobot(state).status).toBe('idle');

    expect(state.routes).toHaveLength(1);

    expect(isRobotHome(state)).toBe(false);

    state = createTask(state, 'task-2', 'station-2', 'station-1');

    const assigned = advanceUntil(
      state,
      (currentState) => getTask(currentState, 'task-2').status === 'in_progress',
    );

    expect(getTask(assigned.state, 'task-2')).toMatchObject({
      robotId: 'robot-1',
      status: 'in_progress',
    });

    expect(isRobotHome(assigned.state)).toBe(false);

    const completed = advanceUntil(assigned.state, (currentState) =>
      isTaskCompleted(currentState, 'task-2'),
    );

    expect(getTask(completed.state, 'task-1').status).toBe('completed');

    expect(getTask(completed.state, 'task-2').status).toBe('completed');
  });

  // 6. Multiple robots

  it('should execute tasks concurrently using multiple robots', () => {
    const config = createInitConfig({
      robotConfigs: [
        createRobotConfig(),
        createRobotConfig({
          id: 'robot-2',
          name: 'Robot 2',
          initialPosition: { x: 1, y: 6 },
          homePosition: { x: 1, y: 6 },
        }),
      ],
      grid: {
        width: 10,
        height: 10,
        obstacles: [],
        stations: [
          {
            id: 'station-1',
            serviceCells: [{ x: 4, y: 1 }],
          },
          {
            id: 'station-2',
            serviceCells: [{ x: 7, y: 1 }],
          },
          {
            id: 'station-3',
            serviceCells: [{ x: 4, y: 6 }],
          },
          {
            id: 'station-4',
            serviceCells: [{ x: 7, y: 6 }],
          },
        ],
      },
    });

    let state = initialize(config);

    state = createTask(state, 'task-1');

    state = createTask(state, 'task-2', 'station-3', 'station-4');

    state = advanceOne(state).state;

    expect(getTask(state, 'task-1')).toMatchObject({
      status: 'in_progress',
      robotId: 'robot-1',
    });

    expect(getTask(state, 'task-2')).toMatchObject({
      status: 'in_progress',
      robotId: 'robot-2',
    });

    const completed = advanceUntil(state, (currentState) =>
      currentState.tasks.every((task) => task.status === 'completed'),
    );

    expectSafeState(completed.state);
  });

  // 7. Nearest robot selection

  it('should assign the task to the robot with the shortest route', () => {
    const config = createInitConfig({
      robotConfigs: [
        createRobotConfig(),
        createRobotConfig({
          id: 'robot-2',
          name: 'Robot 2',
          initialPosition: { x: 3, y: 1 },
          homePosition: { x: 3, y: 1 },
        }),
      ],
    });

    const result = dispatchWithEvents(initialize(config), {
      type: 'CREATE_TASK',
      task: {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
      },
    });

    expect(result.state.tick).toBe(0);
    expect(getTask(result.state)).toMatchObject({
      status: 'in_progress',
      robotId: 'robot-2',
    });

    expect(result.events).toContainEqual({
      type: 'TASK_ASSIGNED',
      taskId: 'task-1',
      robotId: 'robot-2',
    });
  });

  // 8. Faulted idle robot

  it('should not assign tasks to a faulted robot', () => {
    let state = initialize();

    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    state = createTask(state);

    const result = advanceTicks(state, 10);

    expect(getRobot(result.state).status).toBe('fault');

    expect(getRobot(result.state).position).toEqual({
      x: 1,
      y: 1,
    });

    expect(getTask(result.state).status).toBe('queued');

    expect(result.state.routes).toEqual([]);

    expect(result.events.some((event) => event.type === 'TASK_ASSIGNED')).toBe(false);
  });

  // 9. Fault during pickup movement

  it('should requeue the active task when an empty robot faults', () => {
    let state = createTask(initialize());

    state = advanceOne(state).state;

    expect(isTaskInPhase(state, 'TO_PICKUP')).toBe(true);

    const taskBeforeFault = getTask(state);
    const positionBeforeFault = getRobot(state).position;

    const expectedTask = {
      id: taskBeforeFault.id,
      pickupStationId: taskBeforeFault.pickupStationId,
      deliveryStationId: taskBeforeFault.deliveryStationId,
      status: 'queued',
    };

    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    expect(getRobot(state).status).toBe('fault');
    expect(getTask(state)).toEqual(expectedTask);
    expect(state.routes).toEqual([]);

    const paused = advanceTicks(state, 10);

    expect(getRobot(paused.state).position).toEqual(positionBeforeFault);
    expect(getRobot(paused.state).status).toBe('fault');
    expect(getTask(paused.state)).toEqual(expectedTask);
    expect(paused.state.routes).toEqual([]);

    expect(paused.events.some((event) => event.type === 'TASK_ASSIGNED')).toBe(false);
  });

  // 10. Restore and reassign

  it('should allow a restored empty robot to receive a task again', () => {
    let state = createTask(initialize());

    state = advanceOne(state).state;

    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    state = advanceTicks(state, 5).state;

    const beforeRestore = state;
    const restored = dispatchWithEvents(state, {
      type: 'RESTORE_ROBOT',
      robotId: 'robot-1',
    });
    state = restored.state;

    expect(state.tick).toBe(beforeRestore.tick);
    expect(getRobot(state).position).toEqual(getRobot(beforeRestore).position);
    expect(getRobot(state).status).toBe('busy');
    expect(getRobot(state).waitingReason).toBeUndefined();
    expect(getTask(state).status).toBe('in_progress');
    expect(state.routes.some((route) => route.robotId === 'robot-1')).toBe(true);

    const result = advanceUntil(state, (currentState) => isTaskCompleted(currentState));

    expect(getTask(result.state).status).toBe('completed');

    expect(getRobot(result.state).position).toEqual({
      x: 7,
      y: 1,
    });

    expect(restored.events).toContainEqual({
      type: 'TASK_ASSIGNED',
      taskId: 'task-1',
      robotId: 'robot-1',
    });
  });

  // 11. Fault during loading

  it('should cancel loading and restart it after task reassignment', () => {
    let state = createTask(initialize());

    state = advanceUntil(state, (currentState) => isTaskInPhase(currentState, 'LOADING')).state;

    // Make partial loading progress.

    state = advanceOne(state).state;

    expect(isTaskInPhase(state, 'LOADING')).toBe(true);

    expect(getTask(state).remainingHandlingTicks).toBe(state.config.cargoHandlingTicks - 1);

    const taskBeforeFault = getTask(state);

    const expectedTask = {
      id: taskBeforeFault.id,
      pickupStationId: taskBeforeFault.pickupStationId,
      deliveryStationId: taskBeforeFault.deliveryStationId,
      status: 'queued',
    };

    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    expect(getTask(state)).toEqual(expectedTask);

    const paused = advanceTicks(state, 10);

    expect(getTask(paused.state)).toEqual(expectedTask);
    expect(getRobot(paused.state).status).toBe('fault');

    expect(paused.events.some((event) => event.type === 'LOADING_COMPLETED')).toBe(false);

    const restored = dispatchWithEvents(paused.state, {
      type: 'RESTORE_ROBOT',
      robotId: 'robot-1',
    });
    state = restored.state;

    expect(state.tick).toBe(paused.state.tick);
    expect(getRobot(state).status).toBe('busy');
    expect(getTask(state).status).toBe('in_progress');

    const restarted = advanceUntil(state, (currentState) => isTaskInPhase(currentState, 'LOADING'));

    expect(getTask(restarted.state).remainingHandlingTicks).toBe(state.config.cargoHandlingTicks);

    expect(restored.events).toContainEqual({
      type: 'TASK_ASSIGNED',
      taskId: 'task-1',
      robotId: 'robot-1',
    });

    expect(restarted.events).toContainEqual({
      type: 'LOADING_STARTED',
      taskId: 'task-1',
      robotId: 'robot-1',
    });

    const result = advanceUntil(restarted.state, (currentState) => isTaskCompleted(currentState));

    expect(result.events).toContainEqual({
      type: 'LOADING_COMPLETED',
      taskId: 'task-1',
      robotId: 'robot-1',
    });

    expect(getTask(result.state).status).toBe('completed');
  });

  // 12. Fault during delivery

  it('should preserve cargo delivery phase after a robot fault', () => {
    let state = createTask(initialize());

    state = advanceUntil(state, (currentState) => isTaskInPhase(currentState, 'TO_DELIVERY')).state;

    state = advanceOne(state).state;

    expect(isTaskInPhase(state, 'TO_DELIVERY')).toBe(true);

    const taskBeforeFault = getTask(state);

    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-1',
    });

    state = advanceTicks(state, 5).state;

    expect(getTask(state)).toEqual(taskBeforeFault);

    const beforeRestore = state;
    state = dispatchCommand(state, {
      type: 'RESTORE_ROBOT',
      robotId: 'robot-1',
    });

    expect(state.tick).toBe(beforeRestore.tick);
    expect(getTask(state)).toEqual(taskBeforeFault);
    expect(state.routes.some((route) => route.robotId === 'robot-1')).toBe(true);

    const result = advanceUntil(state, (currentState) => isTaskCompleted(currentState));

    expect(
      result.events.some(
        (event) => event.type === 'LOADING_STARTED' || event.type === 'LOADING_COMPLETED',
      ),
    ).toBe(false);

    expect(result.events).toContainEqual({
      type: 'TASK_COMPLETED',
      taskId: 'task-1',
      robotId: 'robot-1',
    });
  });

  // 13. Replanning around a faulted robot

  it('should safely replan around a robot that faults on its route', () => {
    const config = createInitConfig({
      robotConfigs: [
        createRobotConfig(),
        createRobotConfig({
          id: 'robot-2',
          name: 'Robot 2',
          initialPosition: { x: 3, y: 1 },
          initialDirection: 'DOWN',
          homePosition: { x: 3, y: 5 },
          homeDirection: 'DOWN',
        }),
      ],
    });

    let state = initialize(config);

    // Start the second robot's parking movement.
    state = advanceOne(state).state;

    // Fault it before assigning the delivery task.
    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-2',
    });

    const faultPosition = {
      ...getRobot(state, 'robot-2').position,
    };

    state = createTask(state);

    const result = advanceUntil(state, (currentState) => {
      expectSafeState(currentState);

      expect(getRobot(currentState, 'robot-2').position).toEqual(faultPosition);

      return isTaskCompleted(currentState);
    });

    expect(getRobot(result.state, 'robot-2').status).toBe('fault');

    expect(getTask(result.state).status).toBe('completed');
  });

  // 14. Static obstacles

  it('should complete a task by navigating around obstacles', () => {
    const defaultConfig = createInitConfig();

    const config = createInitConfig({
      grid: {
        ...defaultConfig.grid,
        obstacles: [
          { x: 2, y: 1 },
          { x: 3, y: 1 },
          { x: 5, y: 1 },
          { x: 6, y: 1 },
        ],
      },
    });

    const state = createTask(initialize(config));

    const result = advanceUntil(state, (currentState) => {
      expectSafeState(currentState);

      return isTaskCompleted(currentState);
    });

    expect(getRobot(result.state).position).toEqual({
      x: 7,
      y: 1,
    });

    expect(getTask(result.state).status).toBe('completed');
  });

  // 15. Unreachable pickup station

  it('should fail a task immediately when its pickup station is unreachable', () => {
    const defaultConfig = createInitConfig();

    const config = createInitConfig({
      config: {
        cargoHandlingTicks: 2,
        maxSearchTicks: 20,
      },
      grid: {
        ...defaultConfig.grid,
        obstacles: [
          { x: 0, y: 1 },
          { x: 2, y: 1 },
          { x: 1, y: 0 },
          { x: 1, y: 2 },
        ],
      },
    });

    const created = dispatchWithEvents(initialize(config), {
      type: 'CREATE_TASK',
      task: {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
      },
    });

    expect(created.state.tick).toBe(0);
    expect(getTask(created.state)).toEqual({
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

    const result = advanceTicks(created.state, 3);

    expect(getTask(result.state)).toEqual(getTask(created.state));
    expect(result.events).toEqual([]);

    expect(getRobot(result.state).status).toBe('idle');

    expect(result.state.routes).toEqual([]);

    expectSafeState(result.state);
  });

  // 16. Flexible FIFO

  it('should process a reachable task behind an unreachable task', () => {
    const config = createInitConfig({
      config: {
        cargoHandlingTicks: 2,
        maxSearchTicks: 30,
      },
      grid: {
        width: 10,
        height: 10,
        obstacles: [
          { x: 3, y: 1 },
          { x: 5, y: 1 },
          { x: 4, y: 0 },
          { x: 4, y: 2 },
        ],
        stations: [
          {
            id: 'station-1',
            serviceCells: [{ x: 4, y: 1 }],
          },
          {
            id: 'station-2',
            serviceCells: [{ x: 7, y: 1 }],
          },
          {
            id: 'station-3',
            serviceCells: [{ x: 1, y: 4 }],
          },
        ],
      },
    });

    let state = initialize(config);

    state = createTask(state, 'task-1');

    state = createTask(state, 'task-2', 'station-3', 'station-2');

    const result = advanceUntil(state, (currentState) => isTaskCompleted(currentState, 'task-2'));

    expect(getTask(result.state, 'task-1')).toMatchObject({
      status: 'failed',
      failureReason: 'NO_PATH',
    });

    expect(getTask(result.state, 'task-2').status).toBe('completed');
  });

  // 17. Long-running simulation

  it('should maintain safety during a long-running simulation', () => {
    const config = createInitConfig({
      robotConfigs: [
        createRobotConfig(),
        createRobotConfig({
          id: 'robot-2',
          name: 'Robot 2',
          initialPosition: { x: 8, y: 8 },
          initialDirection: 'LEFT',
          homePosition: { x: 8, y: 8 },
          homeDirection: 'LEFT',
        }),
      ],
      grid: {
        width: 10,
        height: 10,
        obstacles: [
          { x: 4, y: 4 },
          { x: 4, y: 5 },
          { x: 5, y: 4 },
          { x: 5, y: 5 },
        ],
        stations: [
          {
            id: 'station-1',
            serviceCells: [{ x: 2, y: 1 }],
          },
          {
            id: 'station-2',
            serviceCells: [{ x: 7, y: 1 }],
          },
          {
            id: 'station-3',
            serviceCells: [{ x: 7, y: 8 }],
          },
          {
            id: 'station-4',
            serviceCells: [{ x: 2, y: 8 }],
          },
        ],
      },
    });

    let state = initialize(config);

    for (let i = 0; i < 300; i++) {
      if (i % 40 === 0 && i < 240) {
        const batch = i / 40;

        state = createTask(state, `task-${batch}-a`, 'station-1', 'station-2');

        state = createTask(state, `task-${batch}-b`, 'station-3', 'station-4');
      }

      const previousState = state;

      state = advanceOne(state).state;

      expectSafeState(state);

      expectNoEdgeCollisions(previousState, state);
    }

    expect(state.tick).toBe(300);

    expect(state.tasks).toHaveLength(12);

    expect(state.tasks.every((task) => task.status === 'completed')).toBe(true);

    expect(isRobotHome(state, 'robot-1')).toBe(true);
    expect(isRobotHome(state, 'robot-2')).toBe(true);
  });

  // 18. Independent simulation instances

  it('should keep multiple simulation states independent', () => {
    const config = createInitConfig();

    const first = initialize(config);
    const second = initialize(config);

    const firstWithTask = createTask(first);

    const completed = advanceUntil(firstWithTask, (currentState) => isTaskCompleted(currentState));

    expect(completed.state.tick).toBeGreaterThan(0);

    expect(getTask(completed.state).status).toBe('completed');

    expect(first.tick).toBe(0);
    expect(first.tasks).toEqual([]);
    expect(first.routes).toEqual([]);

    expect(second.tick).toBe(0);
    expect(second.tasks).toEqual([]);
    expect(second.routes).toEqual([]);

    expect(getRobot(second).position).toEqual({
      x: 1,
      y: 1,
    });

    expect(getRobot(second).status).toBe('idle');

    expect(first).toEqual(second);
  });
  it('should replan an existing delivery route after another robot faults', () => {
    const config = createInitConfig({
      config: {
        cargoHandlingTicks: 2,
        maxSearchTicks: 30,
      },
      grid: {
        width: 10,
        height: 3,
        obstacles: [],
        stations: [
          {
            id: 'station-1',
            serviceCells: [{ x: 0, y: 1 }],
          },
          {
            id: 'station-2',
            serviceCells: [{ x: 8, y: 1 }],
          },
        ],
      },
      robotConfigs: [
        createRobotConfig({
          initialPosition: { x: 0, y: 1 },
          homePosition: { x: 0, y: 1 },
        }),
        createRobotConfig({
          id: 'robot-2',
          name: 'Robot 2',
          initialPosition: { x: 1, y: 1 },
          homePosition: { x: 9, y: 1 },
        }),
      ],
    });

    let state = createTask(initialize(config));

    // Wait until the delivery route depends on the second robot
    // clearing its current position.
    const beforeFault = advanceUntil(
      state,
      (currentState) => {
        if (!isTaskInPhase(currentState, 'TO_DELIVERY')) {
          return false;
        }

        const workingRoute = currentState.routes.find((route) => route.robotId === 'robot-1');

        const blockingRoute = currentState.routes.find((route) => route.robotId === 'robot-2');

        const blocker = getRobot(currentState, 'robot-2');

        return (
          workingRoute !== undefined &&
          blockingRoute !== undefined &&
          workingRoute.steps.some(
            (routeStep) =>
              routeStep.tick > currentState.tick &&
              routeStep.position.x === blocker.position.x &&
              routeStep.position.y === blocker.position.y,
          )
        );
      },
      20,
    );

    state = beforeFault.state;

    const oldRoute = state.routes.find((route) => route.robotId === 'robot-1');

    const taskBeforeFault = structuredClone(getTask(state));

    const faultPosition = {
      ...getRobot(state, 'robot-2').position,
    };

    expect(state.routes).toHaveLength(2);
    expect(oldRoute).toBeDefined();

    expect(taskBeforeFault).toMatchObject({
      status: 'in_progress',
      phase: 'TO_DELIVERY',
      robotId: 'robot-1',
    });

    // Confirm that the existing route will become unsafe.
    expect(
      oldRoute?.steps.some(
        (routeStep) =>
          routeStep.tick > state.tick &&
          routeStep.position.x === faultPosition.x &&
          routeStep.position.y === faultPosition.y,
      ),
    ).toBe(true);

    // Fault and replan through the public API, without advancing time.
    const tickBeforeReplanning = state.tick;
    const beforeDispatch = state;
    const replanned = dispatchWithEvents(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-2',
    });
    state = replanned.state;

    expect(state.tick).toBe(tickBeforeReplanning);
    expect(getRobot(state).position).toEqual(getRobot(beforeDispatch).position);
    expect(getRobot(state, 'robot-2').position).toEqual(faultPosition);
    expect(getRobot(state, 'robot-2').status).toBe('fault');
    expect(state.routes.some((route) => route.robotId === 'robot-2')).toBe(false);
    expectSafeState(state);

    expect(replanned.events[0]).toEqual({
      type: 'ROBOT_FAULT',
      robotId: 'robot-2',
    });

    expect(replanned.events).toContainEqual({
      type: 'ROBOT_WAITING',
      robotId: 'robot-1',
      reason: 'BLOCKED',
    });

    const newRoute = replanned.state.routes.find((route) => route.robotId === 'robot-1');

    expect(newRoute).toBeDefined();
    expect(newRoute).not.toEqual(oldRoute);
    expect(newRoute?.startTick).toBe(tickBeforeReplanning);

    expect(
      newRoute?.steps.some(
        (routeStep) =>
          routeStep.position.x === faultPosition.x && routeStep.position.y === faultPosition.y,
      ),
    ).toBe(false);

    // The task and cargo delivery phase must be preserved.
    expect(getTask(replanned.state)).toEqual(taskBeforeFault);
    expect(getRobot(replanned.state).status).toBe('busy');
    expect(
      state.routes.every((route) =>
        route.steps.every(
          (routeStep) =>
            routeStep.tick <= state.tick ||
            routeStep.position.x !== faultPosition.x ||
            routeStep.position.y !== faultPosition.y,
        ),
      ),
    ).toBe(true);

    // Continue until the original task is completed.
    const events: SimulationEvent[] = [...replanned.events];

    for (let i = 0; i < 100 && !isTaskCompleted(state); i++) {
      const previousState = state;
      const result = advanceOne(state);

      state = result.state;
      events.push(...result.events);

      expectSafeState(state);
      expectNoEdgeCollisions(previousState, state);

      expect(getRobot(state, 'robot-2').position).toEqual(faultPosition);

      expect(getRobot(state, 'robot-2').status).toBe('fault');
    }

    expect(getTask(state).status).toBe('completed');

    expect(getRobot(state).position).toEqual({
      x: 8,
      y: 1,
    });

    expect(events).toContainEqual({
      type: 'TASK_COMPLETED',
      taskId: 'task-1',
      robotId: 'robot-1',
    });

    // The robot must not repeat loading or task assignment.
    expect(
      events.some(
        (event) =>
          event.type === 'TASK_ASSIGNED' ||
          event.type === 'LOADING_STARTED' ||
          event.type === 'LOADING_COMPLETED',
      ),
    ).toBe(false);
  });

  it('should reject unreachable delivery before pickup and allow the robot to execute another task', () => {
    const config = createInitConfig({
      grid: {
        width: 7,
        height: 5,
        obstacles: [
          ...Array.from({ length: 5 }, (_, y) => ({
            x: 3,
            y,
          })),
          { x: 1, y: 2 },
          { x: 5, y: 2 },
          { x: 1, y: 4 },
        ],
        stations: [
          {
            id: 'station-1',
            serviceCells: [
              { x: 1, y: 1 },
              { x: 2, y: 2 },
              { x: 1, y: 3 },
              { x: 0, y: 2 },
            ],
          },
          {
            id: 'station-2',
            serviceCells: [
              { x: 5, y: 1 },
              { x: 6, y: 2 },
              { x: 5, y: 3 },
              { x: 4, y: 2 },
            ],
          },
          {
            id: 'station-3',
            serviceCells: [
              { x: 0, y: 4 },
              { x: 1, y: 3 },
              { x: 2, y: 4 },
            ],
          },
        ],
      },
      robotConfigs: [
        createRobotConfig({
          initialPosition: { x: 0, y: 1 },
          homePosition: { x: 0, y: 1 },
        }),
      ],
    });

    const state = initialize(config);

    const created = dispatchWithEvents(state, {
      type: 'CREATE_TASK',
      task: {
        id: 'task-1',
        pickupStationId: 'station-1',
        deliveryStationId: 'station-2',
      },
    });

    expect(created.state.tick).toBe(state.tick);

    expect(getTask(created.state)).toEqual({
      id: 'task-1',
      pickupStationId: 'station-1',
      deliveryStationId: 'station-2',
      status: 'failed',
      failureReason: 'NO_PATH',
    });

    expect(created.state.robots).toEqual(state.robots);
    expect(created.state.routes).toEqual([]);

    expect(created.events).toEqual([
      {
        type: 'TASK_CREATED',
        taskId: 'task-1',
      },
      {
        type: 'TASK_FAILED',
        taskId: 'task-1',
        failureReason: 'NO_PATH',
      },
    ]);

    const nextState = createTask(created.state, 'task-2', 'station-1', 'station-3');

    const completed = advanceUntil(nextState, (currentState) =>
      isTaskCompleted(currentState, 'task-2'),
    );

    expect(getTask(completed.state, 'task-1').status).toBe('failed');
    expect(getTask(completed.state, 'task-2').status).toBe('completed');
    expect(getRobot(completed.state).status).toBe('idle');

    expectSafeState(completed.state);
  });
  it('should complete a task using a deliverable side of the pickup station', () => {
    const config = createInitConfig({
      grid: {
        width: 7,
        height: 5,
        obstacles: [
          ...Array.from({ length: 5 }, (_, y) => ({
            x: 3,
            y,
          })),
          { x: 6, y: 2 },
        ],
        stations: [
          {
            id: 'station-1',
            serviceCells: [
              { x: 2, y: 2 },
              { x: 4, y: 2 },
            ],
          },
          {
            id: 'station-2',
            serviceCells: [
              { x: 5, y: 2 },
              { x: 6, y: 1 },
              { x: 6, y: 3 },
            ],
          },
        ],
      },
      robotConfigs: [
        createRobotConfig({
          initialPosition: { x: 1, y: 2 },
          homePosition: { x: 1, y: 2 },
        }),
        createRobotConfig({
          id: 'robot-2',
          name: 'Robot 2',
          initialPosition: { x: 4, y: 0 },
          initialDirection: 'DOWN',
          homePosition: { x: 4, y: 0 },
          homeDirection: 'DOWN',
        }),
      ],
    });

    const state = createTask(initialize(config));

    expect(getTask(state)).toMatchObject({
      status: 'in_progress',
      robotId: 'robot-2',
      phase: 'TO_PICKUP',
    });

    const loading = advanceUntil(state, (currentState) => isTaskInPhase(currentState, 'LOADING'));

    expect(getRobot(loading.state, 'robot-2').position).toEqual({
      x: 4,
      y: 2,
    });

    const completed = advanceUntil(loading.state, (currentState) => isTaskCompleted(currentState));

    expect(getTask(completed.state).status).toBe('completed');

    expect(getRobot(completed.state, 'robot-1')).toMatchObject({
      position: { x: 1, y: 2 },
      status: 'idle',
    });

    expect(getRobot(completed.state, 'robot-2').status).toBe('idle');

    expectSafeState(completed.state);
  });
  it('should preserve cargo when delivery is temporarily blocked and complete it after restoration', () => {
    const config = createInitConfig({
      config: {
        cargoHandlingTicks: 2,
        maxSearchTicks: 15,
      },
      grid: {
        width: 7,
        height: 2,
        obstacles: Array.from({ length: 7 }, (_, x) => ({
          x,
          y: 1,
        })),
        stations: [
          {
            id: 'station-1',
            serviceCells: [{ x: 2, y: 0 }],
          },
          {
            id: 'station-2',
            serviceCells: [{ x: 5, y: 0 }],
          },
        ],
      },
      robotConfigs: [
        createRobotConfig({
          initialPosition: { x: 0, y: 0 },
          homePosition: { x: 0, y: 0 },
        }),
        createRobotConfig({
          id: 'robot-2',
          name: 'Blocking robot',
          initialPosition: { x: 4, y: 0 },
          homePosition: { x: 6, y: 0 },
        }),
      ],
    });

    let state = initialize(config);

    state = dispatchCommand(state, {
      type: 'FAULT_ROBOT',
      robotId: 'robot-2',
    });

    state = createTask(state);

    expect(getTask(state)).toMatchObject({
      status: 'in_progress',
      robotId: 'robot-1',
    });

    const blocked = advanceUntil(
      state,
      (currentState) =>
        getRobot(currentState).status === 'waiting' && isTaskInPhase(currentState, 'TO_DELIVERY'),
    );

    expect(getTask(blocked.state)).toMatchObject({
      status: 'in_progress',
      phase: 'TO_DELIVERY',
      robotId: 'robot-1',
    });

    expect(getRobot(blocked.state).waitingReason).toBe('BLOCKED');

    expect(blocked.events.some((event) => event.type === 'TASK_FAILED')).toBe(false);

    const restored = dispatchCommand(blocked.state, {
      type: 'RESTORE_ROBOT',
      robotId: 'robot-2',
    });

    const completed = advanceUntil(restored, (currentState) => isTaskCompleted(currentState));

    expect(getTask(completed.state).status).toBe('completed');
    expect(getRobot(completed.state).status).toBe('idle');

    expectSafeState(completed.state);
  });
});
