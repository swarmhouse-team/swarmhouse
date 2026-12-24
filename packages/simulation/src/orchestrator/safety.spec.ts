import { describe, it, expect } from 'vitest';
import { createSimulationGrid } from '../test-utils/create-simulation-grid';

import type { Grid, RobotState, RobotWaitingReason, RobotRoute, Task } from '../contracts';
import type { SimulationState } from '../core';
import type { OrchestratorResult } from './types';

import { findUnsafeRouteRobotIds, cancelUnsafeRoutes } from './safety';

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
        stations: [],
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

function createForwardRoute(robot: RobotState, distance = 1, startTick = 0): RobotRoute {
  const offsets = {
    UP: { x: 0, y: -1 },
    RIGHT: { x: 1, y: 0 },
    DOWN: { x: 0, y: 1 },
    LEFT: { x: -1, y: 0 },
  };

  const offset = offsets[robot.direction];

  return {
    robotId: robot.id,
    startTick,
    steps: Array.from({ length: distance }, (_, index) => ({
      tick: startTick + index + 1,
      action: 'FORWARD' as const,
      position: {
        x: robot.position.x + offset.x * (index + 1),
        y: robot.position.y + offset.y * (index + 1),
      },
      direction: robot.direction,
    })),
  };
}

function createActiveTask(robotId: string, phase: 'TO_PICKUP' | 'TO_DELIVERY' = 'TO_PICKUP'): Task {
  return {
    id: `task-${robotId}`,
    pickupStationId: 'pickup-1',
    deliveryStationId: 'delivery-1',
    robotId,
    status: 'in_progress',
    phase,
  };
}

function createResult(state: SimulationState): OrchestratorResult {
  return {
    state,
    events: [],
    errors: [],
  };
}

describe('findUnsafeRouteRobotIds', () => {
  it('should return an empty array when there are no routes', () => {
    const state = createState({
      robots: [createRobot()],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([]);
  });

  it('should preserve a route without conflicts', () => {
    const robot = createRobot();

    const state = createState({
      robots: [robot],
      routes: [createForwardRoute(robot, 3)],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([]);
  });

  it.each(['idle', 'busy', 'waiting', 'fault'] as const)(
    'should detect a route blocked by a stationary %s robot',
    (status) => {
      const movingRobot = createRobot({
        id: 'moving-robot',
      });

      const stationaryRobot = createRobot({
        id: 'stationary-robot',
        position: { x: 3, y: 5 },
        ...(status === 'waiting'
          ? {
              status: 'waiting' as const,
              waitingReason: 'BLOCKED' as const,
            }
          : { status }),
      });

      const state = createState({
        robots: [movingRobot, stationaryRobot],
        routes: [createForwardRoute(movingRobot)],
      });

      expect(findUnsafeRouteRobotIds(state)).toEqual([movingRobot.id]);
    },
  );

  it('should detect a conflict several ticks ahead', () => {
    const robot = createRobot();

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 6, y: 5 },
      status: 'fault',
    });

    const state = createState({
      robots: [robot, blocker],
      routes: [createForwardRoute(robot, 5)],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([robot.id]);
  });

  it('should ignore already executed route steps', () => {
    const initialRobot = createRobot();

    const route = createForwardRoute(initialRobot, 4);

    const robot = {
      ...initialRobot,
      position: { x: 4, y: 5 },
    };

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
      status: 'fault',
    });

    const state = createState({
      tick: 2,
      robots: [robot, blocker],
      routes: [route],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([]);
  });

  it('should detect future conflicts in a partially executed route', () => {
    const initialRobot = createRobot();

    const route = createForwardRoute(initialRobot, 4);

    const robot = {
      ...initialRobot,
      position: { x: 4, y: 5 },
    };

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 6, y: 5 },
      status: 'fault',
    });

    const state = createState({
      tick: 2,
      robots: [robot, blocker],
      routes: [route],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([robot.id]);
  });

  it('should allow a route through a cell vacated by another robot', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 2, y: 5 },
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 3, y: 5 },
    });

    const state = createState({
      robots: [robotA, robotB],
      routes: [createForwardRoute(robotA), createForwardRoute(robotB)],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([]);
  });

  it('should detect multiple unsafe routes', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 2, y: 5 },
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 4, y: 5 },
      direction: 'LEFT',
    });

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
      status: 'fault',
    });

    const state = createState({
      robots: [robotA, robotB, blocker],
      routes: [createForwardRoute(robotA), createForwardRoute(robotB)],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([robotA.id, robotB.id]);
  });

  it('should not return the same robot ID multiple times', () => {
    const robot = createRobot();

    const blockerA = createRobot({
      id: 'blocker-a',
      position: { x: 3, y: 5 },
    });

    const blockerB = createRobot({
      id: 'blocker-b',
      position: { x: 4, y: 5 },
    });

    const state = createState({
      robots: [robot, blockerA, blockerB],
      routes: [createForwardRoute(robot, 3)],
    });

    expect(findUnsafeRouteRobotIds(state)).toEqual([robot.id]);
  });
});

describe('cancelUnsafeRoutes', () => {
  it('should preserve the original result when all routes are safe', () => {
    const robot = createRobot();

    const result = createResult(
      createState({
        robots: [robot],
        routes: [createForwardRoute(robot, 3)],
      }),
    );

    expect(cancelUnsafeRoutes(result)).toBe(result);
  });

  it('should cancel an unsafe home route and keep the robot idle', () => {
    const robot = createRobot();

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
      status: 'fault',
    });

    const result = cancelUnsafeRoutes(
      createResult(
        createState({
          robots: [robot, blocker],
          routes: [createForwardRoute(robot)],
        }),
      ),
    );

    expect(result.state.routes).toEqual([]);
    expect(result.state.robots).toEqual([robot, blocker]);

    expect(result.events).toEqual([
      {
        type: 'ROUTE_CANCELLED',
        robotId: robot.id,
      },
    ]);

    expect(result.errors).toEqual([]);
  });

  it.each(['TO_PICKUP', 'TO_DELIVERY'] as const)(
    'should stop a robot in %s phase without cancelling its task',
    (phase) => {
      const robot = createRobot({
        status: 'busy',
      });

      const blocker = createRobot({
        id: 'blocker',
        position: { x: 3, y: 5 },
        status: 'fault',
      });

      const task = createActiveTask(robot.id, phase);

      const result = cancelUnsafeRoutes(
        createResult(
          createState({
            robots: [robot, blocker],
            routes: [createForwardRoute(robot)],
            tasks: [task],
          }),
        ),
      );

      expect(result.state.routes).toEqual([]);

      expect(result.state.robots[0]).toEqual({
        ...robot,
        status: 'waiting',
        waitingReason: 'BLOCKED',
      });

      expect(result.state.tasks).toEqual([task]);

      expect(result.events).toEqual([
        {
          type: 'ROBOT_WAITING',
          robotId: robot.id,
          reason: 'BLOCKED',
        },
      ]);

      expect(result.errors).toEqual([]);
    },
  );

  it('should preserve unaffected routes', () => {
    const robotA = createRobot({
      id: 'robot-a',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 2, y: 10 },
    });

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
      status: 'fault',
    });

    const routeB = createForwardRoute(robotB, 3);

    const result = cancelUnsafeRoutes(
      createResult(
        createState({
          robots: [robotA, robotB, blocker],
          routes: [createForwardRoute(robotA), routeB],
        }),
      ),
    );

    expect(result.state.routes).toEqual([routeB]);
    expect(result.state.robots[1]).toEqual(robotB);
    expect(result.errors).toEqual([]);
  });

  it('should cancel dependent routes in a cascade', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 5, y: 5 },
      status: 'fault',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 4, y: 5 },
    });

    const robotC = createRobot({
      id: 'robot-c',
      position: { x: 3, y: 5 },
    });

    const robotD = createRobot({
      id: 'robot-d',
      position: { x: 2, y: 5 },
    });

    const result = cancelUnsafeRoutes(
      createResult(
        createState({
          robots: [robotA, robotB, robotC, robotD],
          routes: [
            createForwardRoute(robotB),
            createForwardRoute(robotC),
            createForwardRoute(robotD),
          ],
        }),
      ),
    );

    expect(result.state.routes).toEqual([]);

    expect(result.events).toEqual([
      {
        type: 'ROUTE_CANCELLED',
        robotId: robotB.id,
      },
      {
        type: 'ROUTE_CANCELLED',
        robotId: robotC.id,
      },
      {
        type: 'ROUTE_CANCELLED',
        robotId: robotD.id,
      },
    ]);

    expect(result.errors).toEqual([]);
    expect(findUnsafeRouteRobotIds(result.state)).toEqual([]);
  });

  it('should handle a cascade involving busy and idle robots', () => {
    const robotA = createRobot({
      id: 'robot-a',
      position: { x: 5, y: 5 },
      status: 'fault',
    });

    const robotB = createRobot({
      id: 'robot-b',
      position: { x: 4, y: 5 },
      status: 'busy',
    });

    const robotC = createRobot({
      id: 'robot-c',
      position: { x: 3, y: 5 },
      status: 'idle',
    });

    const task = createActiveTask(robotB.id);

    const result = cancelUnsafeRoutes(
      createResult(
        createState({
          robots: [robotA, robotB, robotC],
          routes: [createForwardRoute(robotB), createForwardRoute(robotC)],
          tasks: [task],
        }),
      ),
    );

    expect(result.state.routes).toEqual([]);

    expect(result.state.robots).toEqual([
      robotA,
      {
        ...robotB,
        status: 'waiting',
        waitingReason: 'BLOCKED',
      },
      robotC,
    ]);

    expect(result.state.tasks).toEqual([task]);

    expect(result.events).toEqual([
      {
        type: 'ROBOT_WAITING',
        robotId: robotB.id,
        reason: 'BLOCKED',
      },
      {
        type: 'ROUTE_CANCELLED',
        robotId: robotC.id,
      },
    ]);

    expect(result.errors).toEqual([]);
  });

  it('should preserve previously accumulated events', () => {
    const robot = createRobot();

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
      status: 'fault',
    });

    const input: OrchestratorResult = {
      state: createState({
        robots: [robot, blocker],
        routes: [createForwardRoute(robot)],
      }),
      events: [
        {
          type: 'ROBOT_FAULT',
          robotId: blocker.id,
        },
      ],
      errors: [],
    };

    const result = cancelUnsafeRoutes(input);

    expect(result.events).toEqual([
      {
        type: 'ROBOT_FAULT',
        robotId: blocker.id,
      },
      {
        type: 'ROUTE_CANCELLED',
        robotId: robot.id,
      },
    ]);
  });

  it('should not advance the simulation tick', () => {
    const robot = createRobot();

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
    });

    const result = cancelUnsafeRoutes(
      createResult(
        createState({
          tick: 10,
          robots: [robot, blocker],
          routes: [createForwardRoute(robot, 1, 10)],
        }),
      ),
    );

    expect(result.state.tick).toBe(10);
    expect(result.state.routes).toEqual([]);
  });

  it('should not mutate the original result', () => {
    const robot = createRobot({
      status: 'busy',
    });

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
    });

    const input = createResult(
      createState({
        robots: [robot, blocker],
        routes: [createForwardRoute(robot)],
        tasks: [createActiveTask(robot.id)],
      }),
    );

    const originalResult = structuredClone(input);

    cancelUnsafeRoutes(input);

    expect(input).toEqual(originalResult);
  });

  it('should not emit additional events when called repeatedly', () => {
    const robot = createRobot();

    const blocker = createRobot({
      id: 'blocker',
      position: { x: 3, y: 5 },
    });

    const input = createResult(
      createState({
        robots: [robot, blocker],
        routes: [createForwardRoute(robot)],
      }),
    );

    const firstResult = cancelUnsafeRoutes(input);
    const secondResult = cancelUnsafeRoutes(firstResult);

    expect(secondResult).toBe(firstResult);
    expect(secondResult.events).toHaveLength(1);
  });
});
