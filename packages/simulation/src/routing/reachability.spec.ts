import { describe, expect, it } from 'vitest';

import { buildGrid } from '../connectivity';
import type { GridConfig, RobotState, RobotWaitingReason } from '../contracts';
import type { RoutingRequest } from './types';

import { isGoalReachable, isAnyPositionReachable } from './reachability';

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
    id: 'robot-a',
    position: { x: 0, y: 0 },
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

function createRequest(
  overrides: Partial<Omit<RoutingRequest, 'grid'>> & { grid?: GridConfig } = {},
): RoutingRequest {
  const { grid, ...requestOverrides } = overrides;
  const robot = overrides.robot ?? createRobot();

  return {
    grid: buildGrid(
      grid ?? {
        width: 5,
        height: 5,
        obstacles: [],
        stations: [],
      },
    ),
    robot,
    goal: {
      positions: [{ x: 4, y: 4 }],
    },
    currentTick: 0,
    robots: [robot],
    routes: [],
    maxSearchTicks: 10,
    ...requestOverrides,
  };
}

function createTestGrid(overrides: Partial<GridConfig> = {}): RoutingRequest['grid'] {
  return buildGrid({
    width: 3,
    height: 1,
    obstacles: [],
    stations: [],
    ...overrides,
  });
}

describe('isGoalReachable', () => {
  it('returns true when the goal is reachable on an empty grid', () => {
    expect(isGoalReachable(createRequest())).toBe(true);
  });

  it('returns true when the robot is already at the goal', () => {
    const request = createRequest({
      goal: {
        positions: [{ x: 0, y: 0 }],
      },
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('returns true when a path exists around an obstacle', () => {
    const request = createRequest({
      grid: {
        width: 5,
        height: 5,
        obstacles: [{ x: 1, y: 0 }],
        stations: [],
      },
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('returns false when a wall separates the robot from the goal', () => {
    const request = createRequest({
      grid: {
        width: 5,
        height: 5,
        obstacles: [
          { x: 2, y: 0 },
          { x: 2, y: 1 },
          { x: 2, y: 2 },
          { x: 2, y: 3 },
          { x: 2, y: 4 },
        ],
        stations: [],
      },
    });

    expect(isGoalReachable(request)).toBe(false);
  });

  it('returns true when a wall contains an opening', () => {
    const request = createRequest({
      grid: {
        width: 5,
        height: 5,
        obstacles: [
          { x: 2, y: 0 },
          { x: 2, y: 1 },
          { x: 2, y: 3 },
          { x: 2, y: 4 },
        ],
        stations: [],
      },
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('returns false when the robot is surrounded by obstacles', () => {
    const request = createRequest({
      robot: createRobot({
        position: { x: 2, y: 2 },
      }),
      grid: {
        width: 5,
        height: 5,
        obstacles: [
          { x: 2, y: 1 },
          { x: 3, y: 2 },
          { x: 2, y: 3 },
          { x: 1, y: 2 },
        ],
        stations: [],
      },
    });

    expect(isGoalReachable(request)).toBe(false);
  });

  it('returns false when the goal is an obstacle', () => {
    const request = createRequest({
      grid: {
        width: 5,
        height: 5,
        obstacles: [{ x: 4, y: 4 }],
        stations: [],
      },
    });

    expect(isGoalReachable(request)).toBe(false);
  });

  it('returns false when the goal is outside the grid', () => {
    const request = createRequest({
      goal: {
        positions: [{ x: 5, y: 5 }],
      },
    });

    expect(isGoalReachable(request)).toBe(false);
  });

  it('returns false when no goal positions are provided', () => {
    const request = createRequest({
      goal: {
        positions: [],
      },
    });

    expect(isGoalReachable(request)).toBe(false);
  });

  it('returns true when at least one goal position is reachable', () => {
    const request = createRequest({
      grid: {
        width: 5,
        height: 5,
        obstacles: [{ x: 4, y: 4 }],
        stations: [],
      },
      goal: {
        positions: [
          { x: 4, y: 4 },
          { x: 3, y: 3 },
        ],
      },
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('returns false when all goal positions are unreachable', () => {
    const request = createRequest({
      grid: {
        width: 5,
        height: 5,
        obstacles: [
          { x: 4, y: 4 },
          { x: 3, y: 3 },
        ],
        stations: [],
      },
      goal: {
        positions: [
          { x: 4, y: 4 },
          { x: 3, y: 3 },
        ],
      },
    });

    expect(isGoalReachable(request)).toBe(false);
  });

  it('ignores the required goal direction', () => {
    const request = createRequest({
      goal: {
        positions: [{ x: 0, y: 0 }],
        direction: 'DOWN',
      },
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('ignores the search horizon', () => {
    const request = createRequest({
      maxSearchTicks: 0,
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('ignores other robots blocking the path', () => {
    const robot = createRobot();

    const blockingRobot = createRobot({
      id: 'robot-b',
      position: { x: 1, y: 0 },
      status: 'fault',
    });

    const request = createRequest({
      robot,
      robots: [robot, blockingRobot],
      grid: {
        width: 5,
        height: 1,
        obstacles: [],
        stations: [],
      },
      goal: {
        positions: [{ x: 4, y: 0 }],
      },
    });

    expect(isGoalReachable(request)).toBe(true);
  });

  it('does not mutate the routing request', () => {
    const request = createRequest();
    const original = structuredClone(request);

    isGoalReachable(request);

    expect(request).toEqual(original);
  });
});

describe('isAnyPositionReachable', () => {
  const start = { x: 0, y: 0 };
  const middle = { x: 1, y: 0 };
  const goal = { x: 2, y: 0 };

  it('should return true when the path is clear', () => {
    const grid = createTestGrid();

    expect(isAnyPositionReachable(grid, start, [goal])).toBe(true);
  });

  it('should respect static obstacles', () => {
    const grid = createTestGrid({
      obstacles: [middle],
    });

    expect(isAnyPositionReachable(grid, start, [goal])).toBe(false);
  });

  it('should respect dynamically blocked positions', () => {
    const grid = createTestGrid();

    expect(isAnyPositionReachable(grid, start, [goal], [middle])).toBe(false);
  });

  it('should find a path around a dynamically blocked position', () => {
    const grid = createTestGrid({
      height: 2,
    });

    expect(isAnyPositionReachable(grid, start, [goal], [middle])).toBe(true);
  });

  it('should allow traversal from a dynamically blocked start position', () => {
    const grid = createTestGrid();

    expect(isAnyPositionReachable(grid, start, [goal], [start])).toBe(true);
  });

  it('should reject a start position on a static obstacle', () => {
    const grid = createTestGrid({
      obstacles: [start],
    });

    expect(isAnyPositionReachable(grid, start, [goal])).toBe(false);
  });

  it('should prioritize static obstacles over the blocked start exception', () => {
    const grid = createTestGrid({
      obstacles: [start],
    });

    expect(isAnyPositionReachable(grid, start, [goal], [start])).toBe(false);
  });

  it('should reject a dynamically blocked goal', () => {
    const grid = createTestGrid();

    expect(isAnyPositionReachable(grid, start, [goal], [goal])).toBe(false);
  });

  it('should restore reachability after a dynamic obstacle is removed', () => {
    const grid = createTestGrid();

    expect(isAnyPositionReachable(grid, start, [goal], [middle])).toBe(false);

    expect(isAnyPositionReachable(grid, start, [goal], [])).toBe(true);
  });

  it('should respect static and dynamic obstacles together', () => {
    const grid = createTestGrid({
      height: 2,
      obstacles: [middle],
    });

    const blockedPositions = [{ x: 1, y: 1 }];

    expect(isAnyPositionReachable(grid, start, [goal])).toBe(true);

    expect(isAnyPositionReachable(grid, start, [goal], blockedPositions)).toBe(false);
  });

  it('should not mutate input data', () => {
    const grid = createTestGrid({
      height: 2,
      obstacles: [middle],
    });

    const blockedPositions = [start, { x: 1, y: 1 }];
    const goals = [goal];

    const original = structuredClone({
      grid,
      start,
      goals,
      blockedPositions,
    });

    isAnyPositionReachable(grid, start, goals, blockedPositions);

    expect({ grid, start, goals, blockedPositions }).toEqual(original);
  });
});
