import { describe, expect, it } from 'vitest';

import type { SimulationState, Task } from '../index';

import { createSimulation, simulationStateSchema, step } from '../index';
import { simulationConfigSchema } from '../contracts/config';
import {
  gridConfigSchema,
  gridSchema,
  stationConfigSchema,
  stationSchema,
} from '../contracts/grid';
import { positionSchema } from '../contracts/position';
import { directionSchema, robotConfigSchema, robotStateSchema } from '../contracts/robot';
import { robotActionSchema, robotRouteSchema, routeStepSchema } from '../contracts/route';
import { taskSchema } from '../contracts/task';

const config = {
  cargoHandlingTicks: 3,
  maxSearchTicks: 30,
};

const gridConfig = {
  width: 5,
  height: 3,
  obstacles: [{ x: 2, y: 1 }],
  stations: [
    {
      id: 'station-1',
      position: { x: 1, y: 1 },
    },
    {
      id: 'station-2',
      position: { x: 4, y: 1 },
    },
  ],
};

const robotConfig = {
  id: 'robot-1',
  name: 'Robot 1',
  initialPosition: { x: 0, y: 0 },
  initialDirection: 'RIGHT',
  homePosition: { x: 0, y: 0 },
  homeDirection: 'RIGHT',
} as const;

const robotBase = {
  id: 'robot-1',
  position: { x: 0, y: 0 },
  direction: 'RIGHT',
} as const;

const routeStep = {
  tick: 1,
  action: 'FORWARD',
  position: { x: 1, y: 0 },
  direction: 'RIGHT',
} as const;

const route = {
  robotId: 'robot-1',
  startTick: 0,
  steps: [routeStep],
};

const taskBase = {
  id: 'task-1',
  pickupStationId: 'station-1',
  deliveryStationId: 'station-2',
};

const validTasks = [
  {
    ...taskBase,
    status: 'queued',
  },
  {
    ...taskBase,
    status: 'in_progress',
    robotId: 'robot-1',
    phase: 'TO_PICKUP',
  },
  {
    ...taskBase,
    status: 'in_progress',
    robotId: 'robot-1',
    phase: 'TO_DELIVERY',
  },
  {
    ...taskBase,
    status: 'in_progress',
    robotId: 'robot-1',
    phase: 'LOADING',
    remainingHandlingTicks: 3,
  },
  {
    ...taskBase,
    status: 'in_progress',
    robotId: 'robot-1',
    phase: 'UNLOADING',
    remainingHandlingTicks: 2,
  },
  {
    ...taskBase,
    status: 'completed',
    robotId: 'robot-1',
  },
  {
    ...taskBase,
    status: 'failed',
    failureReason: 'NO_PATH',
  },
  {
    ...taskBase,
    status: 'failed',
    robotId: 'robot-1',
    phase: 'TO_PICKUP',
    failureReason: 'NO_PATH',
  },
  {
    ...taskBase,
    status: 'failed',
    robotId: 'robot-1',
    phase: 'TO_DELIVERY',
    failureReason: 'NO_PATH',
  },
] as const satisfies readonly Task[];

function makeInitialState(): SimulationState {
  const result = createSimulation({
    config,
    grid: gridConfig,
    robotConfigs: [robotConfig],
  });

  if (!result.success) {
    throw new Error('Failed to create test simulation');
  }

  return result.state;
}

const grid = makeInitialState().grid;

function makeActiveState(): SimulationState {
  return {
    ...makeInitialState(),
    robots: [
      {
        ...robotBase,
        status: 'busy',
      },
    ],
    routes: [route],
    tasks: [
      {
        ...taskBase,
        status: 'in_progress',
        robotId: 'robot-1',
        phase: 'TO_PICKUP',
      },
    ],
  };
}

describe('simulationConfigSchema', () => {
  it('accepts valid configuration', () => {
    expect(simulationConfigSchema.parse(config)).toEqual(config);
  });

  it.each([0, -1, 1.5, NaN, Infinity, '3', null])(
    'rejects invalid cargoHandlingTicks: %s',
    (value) => {
      expect(
        simulationConfigSchema.safeParse({
          ...config,
          cargoHandlingTicks: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each([0, -1, 1.5, NaN, Infinity, '30', null])(
    'rejects invalid maxSearchTicks: %s',
    (value) => {
      expect(
        simulationConfigSchema.safeParse({
          ...config,
          maxSearchTicks: value,
        }).success,
      ).toBe(false);
    },
  );

  it('rejects missing configuration fields', () => {
    expect(
      simulationConfigSchema.safeParse({
        cargoHandlingTicks: 3,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown fields', () => {
    expect(
      simulationConfigSchema.safeParse({
        ...config,
        unexpected: true,
      }).success,
    ).toBe(false);
  });
});

describe('positionSchema', () => {
  it.each([
    { x: 0, y: 0 },
    { x: 1, y: 5 },
    { x: 100, y: 200 },
  ])('accepts valid position %j', (position) => {
    expect(positionSchema.parse(position)).toEqual(position);
  });

  it.each([
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 1.5, y: 0 },
    { x: 0, y: 1.5 },
    { x: '1', y: 0 },
    { x: 0 },
    { x: 0, y: 0, z: 0 },
    null,
  ])('rejects invalid position %j', (position) => {
    expect(positionSchema.safeParse(position).success).toBe(false);
  });
});

describe('gridConfigSchema and stationConfigSchema', () => {
  it('accepts physical station positions as input', () => {
    expect(gridConfigSchema.parse(gridConfig)).toEqual(gridConfig);
  });

  it('rejects prepared service cells in a station config', () => {
    expect(stationConfigSchema.safeParse(grid.stations[0]).success).toBe(false);
  });

  it('rejects a prepared station without a position', () => {
    const { id, serviceCells } = grid.stations[0];
    expect(stationSchema.safeParse({ id, serviceCells }).success).toBe(false);
  });
});

describe('gridSchema and stationSchema', () => {
  it('accepts a valid grid', () => {
    expect(gridSchema.parse(grid)).toEqual(grid);
  });

  it('accepts a grid without obstacles or stations', () => {
    expect(
      gridSchema.safeParse({
        width: 5,
        height: 5,
        obstacles: [],
        stations: [],
      }).success,
    ).toBe(true);
  });

  it.each([0, -1, 1.5, '5'])('rejects invalid grid dimensions: %s', (value) => {
    expect(
      gridSchema.safeParse({
        ...grid,
        width: value,
      }).success,
    ).toBe(false);

    expect(
      gridSchema.safeParse({
        ...grid,
        height: value,
      }).success,
    ).toBe(false);
  });

  it('rejects invalid obstacle coordinates', () => {
    expect(
      gridSchema.safeParse({
        ...grid,
        obstacles: [{ x: -1, y: 0 }],
      }).success,
    ).toBe(false);
  });

  it('accepts a valid station', () => {
    expect(stationSchema.safeParse(grid.stations[0]).success).toBe(true);
  });

  it('rejects a station without service cells', () => {
    expect(
      stationSchema.safeParse({
        id: 'station-1',
        position: { x: 1, y: 1 },
        serviceCells: [],
      }).success,
    ).toBe(false);
  });

  it('rejects invalid service cell coordinates', () => {
    expect(
      stationSchema.safeParse({
        id: 'station-1',
        position: { x: 1, y: 1 },
        serviceCells: [{ x: 0, y: -1 }],
      }).success,
    ).toBe(false);
  });
});

describe('directionSchema', () => {
  it.each(['UP', 'RIGHT', 'DOWN', 'LEFT'])('accepts direction %s', (direction) => {
    expect(directionSchema.parse(direction)).toBe(direction);
  });

  it.each(['NORTH', 'up', '', 1, null])('rejects invalid direction %s', (direction) => {
    expect(directionSchema.safeParse(direction).success).toBe(false);
  });
});

describe('robotConfigSchema', () => {
  it('accepts a valid robot config', () => {
    expect(robotConfigSchema.parse(robotConfig)).toEqual(robotConfig);
  });

  it('rejects invalid initial direction', () => {
    expect(
      robotConfigSchema.safeParse({
        ...robotConfig,
        initialDirection: 'NORTH',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid home direction', () => {
    expect(
      robotConfigSchema.safeParse({
        ...robotConfig,
        homeDirection: 'SOUTH',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid initial position', () => {
    expect(
      robotConfigSchema.safeParse({
        ...robotConfig,
        initialPosition: { x: -1, y: 0 },
      }).success,
    ).toBe(false);
  });

  it('rejects invalid home position', () => {
    expect(
      robotConfigSchema.safeParse({
        ...robotConfig,
        homePosition: { x: 0, y: 1.5 },
      }).success,
    ).toBe(false);
  });
});

describe('robotStateSchema', () => {
  it.each(['idle', 'busy', 'fault'])('accepts status %s without waiting reason', (status) => {
    const robot = { ...robotBase, status };

    expect(robotStateSchema.parse(robot)).toEqual(robot);
  });

  it.each(['WAITING_FOR_PATH', 'BLOCKED'])(
    'accepts waiting robot with reason %s',
    (waitingReason) => {
      const robot = {
        ...robotBase,
        status: 'waiting',
        waitingReason,
      };

      expect(robotStateSchema.parse(robot)).toEqual(robot);
    },
  );

  it('rejects waiting robot without waiting reason', () => {
    expect(
      robotStateSchema.safeParse({
        ...robotBase,
        status: 'waiting',
      }).success,
    ).toBe(false);
  });

  it.each(['idle', 'busy', 'fault'])('rejects waiting reason for status %s', (status) => {
    expect(
      robotStateSchema.safeParse({
        ...robotBase,
        status,
        waitingReason: 'BLOCKED',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown waiting reason', () => {
    expect(
      robotStateSchema.safeParse({
        ...robotBase,
        status: 'waiting',
        waitingReason: 'UNKNOWN',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown robot status', () => {
    expect(
      robotStateSchema.safeParse({
        ...robotBase,
        status: 'running',
      }).success,
    ).toBe(false);
  });
});

describe('robotActionSchema', () => {
  it.each(['FORWARD', 'TURN_LEFT', 'TURN_RIGHT', 'WAIT'])('accepts action %s', (action) => {
    expect(robotActionSchema.parse(action)).toBe(action);
  });

  it.each(['BACKWARD', 'STOP', '', null])('rejects invalid action %s', (action) => {
    expect(robotActionSchema.safeParse(action).success).toBe(false);
  });
});

describe('routeStepSchema and robotRouteSchema', () => {
  it('accepts a valid route step', () => {
    expect(routeStepSchema.parse(routeStep)).toEqual(routeStep);
  });

  it('accepts a valid route', () => {
    expect(robotRouteSchema.parse(route)).toEqual(route);
  });

  it('accepts a zero-length route', () => {
    const emptyRoute = {
      ...route,
      steps: [],
    };

    expect(robotRouteSchema.parse(emptyRoute)).toEqual(emptyRoute);
  });

  it.each([-1, 1.5, '1'])('rejects invalid step tick: %s', (tick) => {
    expect(
      routeStepSchema.safeParse({
        ...routeStep,
        tick,
      }).success,
    ).toBe(false);
  });

  it.each([-1, 1.5, '0'])('rejects invalid start tick: %s', (startTick) => {
    expect(
      robotRouteSchema.safeParse({
        ...route,
        startTick,
      }).success,
    ).toBe(false);
  });

  it('rejects a route containing an invalid action', () => {
    expect(
      robotRouteSchema.safeParse({
        ...route,
        steps: [{ ...routeStep, action: 'STOP' }],
      }).success,
    ).toBe(false);
  });

  it('rejects a route without steps', () => {
    expect(
      robotRouteSchema.safeParse({
        robotId: 'robot-1',
        startTick: 0,
      }).success,
    ).toBe(false);
  });
});

describe('taskSchema', () => {
  it.each(validTasks)('accepts valid task %j', (task) => {
    expect(taskSchema.parse(task)).toEqual(task);
  });

  it.each([
    {
      ...taskBase,
      status: 'queued',
      robotId: 'robot-1',
    },
    {
      ...taskBase,
      status: 'queued',
      phase: 'TO_PICKUP',
    },
    {
      ...taskBase,
      status: 'queued',
      failureReason: 'NO_PATH',
    },
    {
      ...taskBase,
      status: 'in_progress',
      phase: 'TO_PICKUP',
    },
    {
      ...taskBase,
      status: 'in_progress',
      robotId: 'robot-1',
    },
    {
      ...taskBase,
      status: 'in_progress',
      robotId: 'robot-1',
      phase: 'TO_PICKUP',
      remainingHandlingTicks: 3,
    },
    {
      ...taskBase,
      status: 'in_progress',
      robotId: 'robot-1',
      phase: 'LOADING',
    },
    {
      ...taskBase,
      status: 'in_progress',
      robotId: 'robot-1',
      phase: 'UNLOADING',
    },
    {
      ...taskBase,
      status: 'in_progress',
      robotId: 'robot-1',
      phase: 'LOADING',
      remainingHandlingTicks: -1,
    },
    {
      ...taskBase,
      status: 'in_progress',
      robotId: 'robot-1',
      phase: 'LOADING',
      remainingHandlingTicks: 1.5,
    },
    {
      ...taskBase,
      status: 'completed',
    },
    {
      ...taskBase,
      status: 'completed',
      robotId: 'robot-1',
      phase: 'TO_DELIVERY',
    },
    {
      ...taskBase,
      status: 'completed',
      robotId: 'robot-1',
      failureReason: 'NO_PATH',
    },
    {
      ...taskBase,
      status: 'failed',
    },
    {
      ...taskBase,
      status: 'failed',
      failureReason: 'UNKNOWN',
    },
    {
      ...taskBase,
      status: 'failed',
      failureReason: 'NO_PATH',
      robotId: 'robot-1',
    },
    {
      ...taskBase,
      status: 'failed',
      failureReason: 'NO_PATH',
      phase: 'TO_PICKUP',
    },
    {
      ...taskBase,
      status: 'failed',
      failureReason: 'NO_PATH',
      robotId: 'robot-1',
      phase: 'LOADING',
    },
    {
      ...taskBase,
      status: 'running',
    },
  ])('rejects invalid task %j', (task) => {
    expect(taskSchema.safeParse(task).success).toBe(false);
  });
});

describe('simulationStateSchema', () => {
  it('accepts state produced by createSimulation', () => {
    const state = makeInitialState();

    expect(simulationStateSchema.parse(state)).toEqual(state);
  });

  it('accepts active simulation state', () => {
    const state = makeActiveState();

    expect(simulationStateSchema.parse(state)).toEqual(state);
  });

  it('accepts a simulation without robots', () => {
    const state = {
      ...makeInitialState(),
      robots: [],
      robotConfigs: [],
    };

    expect(simulationStateSchema.parse(state)).toEqual(state);
  });

  it.each([-1, 1.5, '1', null])('rejects invalid simulation tick: %s', (tick) => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        tick,
      }).success,
    ).toBe(false);
  });

  it('rejects state with missing fields', () => {
    expect(
      simulationStateSchema.safeParse({
        tick: 0,
        config,
        grid,
      }).success,
    ).toBe(false);
  });

  it('rejects state with unknown fields', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        unexpected: true,
      }).success,
    ).toBe(false);
  });

  it('rejects state with invalid configuration', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        config: {
          ...config,
          maxSearchTicks: 0,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects state with invalid grid', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        grid: { ...grid, width: 0 },
      }).success,
    ).toBe(false);
  });

  it('rejects state with invalid robot config', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        robotConfigs: [{ ...robotConfig, homeDirection: 'UNKNOWN' }],
      }).success,
    ).toBe(false);
  });

  it('rejects state with invalid robot', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        robots: [{ ...robotBase, status: 'waiting' }],
      }).success,
    ).toBe(false);
  });

  it('rejects state with invalid route', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        routes: [{ ...route, startTick: -1 }],
      }).success,
    ).toBe(false);
  });

  it('rejects state with invalid task', () => {
    expect(
      simulationStateSchema.safeParse({
        ...makeInitialState(),
        tasks: [{ ...taskBase, status: 'failed' }],
      }).success,
    ).toBe(false);
  });

  it.each([null, undefined, [], 'invalid', 123])('rejects invalid root value %j', (value) => {
    expect(simulationStateSchema.safeParse(value).success).toBe(false);
  });
});

describe('simulation state serialization', () => {
  it('restores initial state after JSON serialization', () => {
    const state = makeInitialState();

    const raw = JSON.stringify(state);
    const decoded: unknown = JSON.parse(raw);
    const restored = simulationStateSchema.parse(decoded);

    expect(restored).toEqual(state);
  });

  it('restores active state with robots, routes and tasks', () => {
    const state = makeActiveState();

    const raw = JSON.stringify(state);
    const decoded: unknown = JSON.parse(raw);
    const restored = simulationStateSchema.parse(decoded);

    expect(restored).toEqual(state);
  });

  it.each(validTasks)('restores serialized task %j', (task) => {
    const decoded: unknown = JSON.parse(JSON.stringify(task));

    expect(taskSchema.parse(decoded)).toEqual(task);
  });

  it('restores state produced by step', () => {
    const result = step(makeActiveState());

    expect(result.success).toBe(true);

    if (!result.success) {
      throw new Error('Simulation step failed');
    }

    const decoded: unknown = JSON.parse(JSON.stringify(result.state));

    expect(simulationStateSchema.parse(decoded)).toEqual(result.state);
  });

  it('continues simulation identically after restoration', () => {
    const state = makeActiveState();

    const decoded: unknown = JSON.parse(JSON.stringify(state));
    const restored = simulationStateSchema.parse(decoded);

    const originalResult = step(state);
    const restoredResult = step(restored);

    expect(originalResult.success).toBe(true);
    expect(restoredResult).toEqual(originalResult);
  });
});
