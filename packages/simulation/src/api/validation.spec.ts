// These tests construct prepared states/service-cell graphs directly, not physical input maps.
// Station positions are metadata here; createSimulation tests cover physical geometry.
import { describe, it, expect } from 'vitest';

import type { Grid, RobotConfig, Direction, Position, SimulationConfig } from '../contracts';

import { validateConfig, validateGrid, validateRobotConfigs } from './validation';

function createConfig(overrides: Partial<SimulationConfig> = {}): SimulationConfig {
  return {
    cargoHandlingTicks: 2,
    maxSearchTicks: 100,
    ...overrides,
  };
}

function createGrid(overrides: Partial<Grid> = {}): Grid {
  return {
    width: 10,
    height: 10,
    obstacles: [],
    stations: [],
    ...overrides,
  };
}

function createRobotConfig(overrides: Partial<RobotConfig> = {}): RobotConfig {
  return {
    id: 'robot-1',
    name: 'Robot 1',
    initialPosition: { x: 0, y: 0 },
    initialDirection: 'RIGHT',
    homePosition: { x: 0, y: 1 },
    homeDirection: 'UP',
    ...overrides,
  };
}

describe('validateConfig', () => {
  it('should accept a valid configuration', () => {
    expect(validateConfig(createConfig())).toEqual([]);
  });

  it('should accept minimum valid configuration values', () => {
    const config = createConfig({
      cargoHandlingTicks: 1,
      maxSearchTicks: 1,
    });

    expect(validateConfig(config)).toEqual([]);
  });

  it.each([0, -1, 1.5, NaN, Infinity])('should reject invalid cargoHandlingTicks: %s', (value) => {
    const errors = validateConfig(createConfig({ cargoHandlingTicks: value }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_CONFIG',
      message: 'cargoHandlingTicks must be a positive integer',
    });
  });

  it.each([0, -1, 1.5, NaN, Infinity])('should reject invalid maxSearchTicks: %s', (value) => {
    const errors = validateConfig(createConfig({ maxSearchTicks: value }));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_CONFIG',
      message: 'maxSearchTicks must be a positive integer',
    });
  });

  it('should return errors for both invalid parameters', () => {
    const errors = validateConfig({
      cargoHandlingTicks: 0,
      maxSearchTicks: -1,
    });

    expect(errors).toHaveLength(2);
    expect(errors.every((error) => error.code === 'INVALID_CONFIG')).toBe(true);
  });
});

describe('validateGrid', () => {
  it('should accept an empty valid grid', () => {
    expect(validateGrid(createGrid())).toEqual([]);
  });

  it('should accept a grid with minimum dimensions', () => {
    const grid = createGrid({
      width: 1,
      height: 1,
    });

    expect(validateGrid(grid)).toEqual([]);
  });

  it('should accept a valid grid with obstacles and stations', () => {
    const grid = createGrid({
      obstacles: [
        { x: 2, y: 2 },
        { x: 3, y: 3 },
      ],
      stations: [
        {
          id: 'station-1',
          position: { x: 1, y: 1 },
          serviceCells: [
            { x: 1, y: 2 },
            { x: 1, y: 3 },
          ],
        },
        {
          id: 'station-2',
          position: { x: 5, y: 4 },
          serviceCells: [{ x: 5, y: 5 }],
        },
      ],
    });

    expect(validateGrid(grid)).toEqual([]);
  });

  it.each([0, -1, 1.5, NaN, Infinity])('should reject invalid grid width: %s', (width) => {
    const errors = validateGrid(createGrid({ width }));

    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('INVALID_GRID');
  });

  it.each([0, -1, 1.5, NaN, Infinity])('should reject invalid grid height: %s', (height) => {
    const errors = validateGrid(createGrid({ height }));

    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('INVALID_GRID');
  });

  it('should stop grid validation when dimensions are invalid', () => {
    const grid = createGrid({
      width: 0,
      obstacles: [{ x: -1, y: -1 }],
      stations: [
        {
          id: 'station-1',
          position: { x: 0, y: 1 },
          serviceCells: [],
        },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('INVALID_GRID');
  });

  const invalidPositions: Position[] = [
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 10, y: 0 },
    { x: 0, y: 10 },
    { x: 1.5, y: 0 },
    { x: 0, y: 1.5 },
    { x: NaN, y: 0 },
    { x: 0, y: NaN },
    { x: Infinity, y: 0 },
    { x: 0, y: Infinity },
  ];

  it.each(invalidPositions)('should reject invalid obstacle position: %j', (position) => {
    const grid = createGrid({
      obstacles: [position],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_OBSTACLE',
      position,
    });
  });

  it('should accept obstacles on grid boundaries', () => {
    const grid = createGrid({
      obstacles: [
        { x: 0, y: 0 },
        { x: 9, y: 0 },
        { x: 0, y: 9 },
        { x: 9, y: 9 },
      ],
    });

    expect(validateGrid(grid)).toEqual([]);
  });

  it('should reject duplicate obstacle positions', () => {
    const grid = createGrid({
      obstacles: [
        { x: 2, y: 2 },
        { x: 2, y: 2 },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'DUPLICATE_OBSTACLE',
      position: { x: 2, y: 2 },
    });
  });

  it('should reject duplicate station IDs', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-1',
          position: { x: 1, y: 0 },
          serviceCells: [{ x: 1, y: 1 }],
        },
        {
          id: 'station-1',
          position: { x: 2, y: 1 },
          serviceCells: [{ x: 2, y: 2 }],
        },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'DUPLICATE_STATION_ID',
      stationId: 'station-1',
    });
  });

  it('should reject a station without service cells', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-1',
          position: { x: 0, y: 1 },
          serviceCells: [],
        },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_SERVICE_CELL',
      stationId: 'station-1',
    });
  });

  it.each(invalidPositions)('should reject invalid service cell position: %j', (position) => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-1',
          position: { x: 0, y: 1 },
          serviceCells: [position],
        },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_SERVICE_CELL',
      stationId: 'station-1',
      position,
    });
  });

  it('should reject a service cell on an obstacle', () => {
    const grid = createGrid({
      obstacles: [{ x: 2, y: 2 }],
      stations: [
        {
          id: 'station-1',
          position: { x: 2, y: 1 },
          serviceCells: [{ x: 2, y: 2 }],
        },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_SERVICE_CELL',
      stationId: 'station-1',
      position: { x: 2, y: 2 },
    });
  });

  it('should accept service cells on grid boundaries', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-1',
          position: { x: 0, y: 1 },
          serviceCells: [
            { x: 0, y: 0 },
            { x: 9, y: 9 },
          ],
        },
      ],
    });

    expect(validateGrid(grid)).toEqual([]);
  });

  it('should allow different stations to share a service cell', () => {
    const grid = createGrid({
      stations: [
        {
          id: 'station-1',
          position: { x: 2, y: 1 },
          serviceCells: [{ x: 2, y: 2 }],
        },
        {
          id: 'station-2',
          position: { x: 2, y: 1 },
          serviceCells: [{ x: 2, y: 2 }],
        },
      ],
    });

    expect(validateGrid(grid)).toEqual([]);
  });

  it('should return multiple grid validation errors', () => {
    const grid = createGrid({
      obstacles: [
        { x: -1, y: 0 },
        { x: 2, y: 2 },
        { x: 2, y: 2 },
      ],
      stations: [
        {
          id: 'station-1',
          position: { x: 0, y: 1 },
          serviceCells: [],
        },
        {
          id: 'station-1',
          position: { x: 2, y: 1 },
          serviceCells: [{ x: 2, y: 2 }],
        },
      ],
    });

    const errors = validateGrid(grid);

    expect(errors).toHaveLength(5);

    expect(errors.map((error) => error.code)).toEqual([
      'INVALID_OBSTACLE',
      'DUPLICATE_OBSTACLE',
      'INVALID_SERVICE_CELL',
      'DUPLICATE_STATION_ID',
      'INVALID_SERVICE_CELL',
    ]);
  });
});

describe('validateRobotConfigs', () => {
  it('should accept an empty robot configuration list', () => {
    expect(validateRobotConfigs([], createGrid())).toEqual([]);
  });

  it('should accept a valid robot configuration', () => {
    const errors = validateRobotConfigs([createRobotConfig()], createGrid());

    expect(errors).toEqual([]);
  });

  it('should accept multiple valid robot configurations', () => {
    const robots = [
      createRobotConfig(),
      createRobotConfig({
        id: 'robot-2',
        name: 'Robot 2',
        initialPosition: { x: 2, y: 0 },
        homePosition: { x: 2, y: 1 },
      }),
    ];

    expect(validateRobotConfigs(robots, createGrid())).toEqual([]);
  });

  it('should reject duplicate robot IDs', () => {
    const robots = [
      createRobotConfig(),
      createRobotConfig({
        initialPosition: { x: 2, y: 0 },
        homePosition: { x: 2, y: 1 },
      }),
    ];

    const errors = validateRobotConfigs(robots, createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'DUPLICATE_ROBOT_ID',
      robotId: 'robot-1',
    });
  });

  const invalidPositions: Position[] = [
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 10, y: 0 },
    { x: 0, y: 10 },
    { x: 1.5, y: 0 },
    { x: 0, y: 1.5 },
    { x: NaN, y: 0 },
    { x: 0, y: NaN },
    { x: Infinity, y: 0 },
    { x: 0, y: Infinity },
  ];

  it.each(invalidPositions)('should reject invalid initial position: %j', (position) => {
    const robot = createRobotConfig({
      initialPosition: position,
    });

    const errors = validateRobotConfigs([robot], createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_INITIAL_POSITION',
      robotId: robot.id,
      position,
    });
  });

  it.each(invalidPositions)('should reject invalid home position: %j', (position) => {
    const robot = createRobotConfig({
      homePosition: position,
    });

    const errors = validateRobotConfigs([robot], createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_HOME_POSITION',
      robotId: robot.id,
      position,
    });
  });

  it('should reject an initial position on an obstacle', () => {
    const robot = createRobotConfig();

    const grid = createGrid({
      obstacles: [robot.initialPosition],
    });

    const errors = validateRobotConfigs([robot], grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_INITIAL_POSITION',
      robotId: robot.id,
      position: robot.initialPosition,
    });
  });

  it('should reject a home position on an obstacle', () => {
    const robot = createRobotConfig();

    const grid = createGrid({
      obstacles: [robot.homePosition],
    });

    const errors = validateRobotConfigs([robot], grid);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_HOME_POSITION',
      robotId: robot.id,
      position: robot.homePosition,
    });
  });

  it('should accept robot positions on grid boundaries', () => {
    const robot = createRobotConfig({
      initialPosition: { x: 0, y: 0 },
      homePosition: { x: 9, y: 9 },
    });

    expect(validateRobotConfigs([robot], createGrid())).toEqual([]);
  });

  it('should reject duplicate initial positions', () => {
    const robots = [
      createRobotConfig(),
      createRobotConfig({
        id: 'robot-2',
        homePosition: { x: 2, y: 1 },
      }),
    ];

    const errors = validateRobotConfigs(robots, createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'DUPLICATE_INITIAL_POSITION',
      robotId: 'robot-2',
      position: { x: 0, y: 0 },
    });
  });

  it('should reject duplicate home positions', () => {
    const robots = [
      createRobotConfig(),
      createRobotConfig({
        id: 'robot-2',
        initialPosition: { x: 2, y: 0 },
      }),
    ];

    const errors = validateRobotConfigs(robots, createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'DUPLICATE_HOME_POSITION',
      robotId: 'robot-2',
      position: { x: 0, y: 1 },
    });
  });

  it('should allow a robot to start at its own home position', () => {
    const robot = createRobotConfig({
      initialPosition: { x: 1, y: 1 },
      homePosition: { x: 1, y: 1 },
    });

    expect(validateRobotConfigs([robot], createGrid())).toEqual([]);
  });

  it('should allow a robot to start at another robot home position', () => {
    const robots = [
      createRobotConfig(),
      createRobotConfig({
        id: 'robot-2',
        initialPosition: { x: 0, y: 1 },
        homePosition: { x: 2, y: 2 },
      }),
    ];

    expect(validateRobotConfigs(robots, createGrid())).toEqual([]);
  });

  const validDirections: Direction[] = ['UP', 'RIGHT', 'DOWN', 'LEFT'];

  it.each(validDirections)('should accept valid initial direction: %s', (direction) => {
    const robot = createRobotConfig({
      initialDirection: direction,
    });

    expect(validateRobotConfigs([robot], createGrid())).toEqual([]);
  });

  it.each(validDirections)('should accept valid home direction: %s', (direction) => {
    const robot = createRobotConfig({
      homeDirection: direction,
    });

    expect(validateRobotConfigs([robot], createGrid())).toEqual([]);
  });

  const invalidDirections = ['NORTH', 'up', '', null, undefined, 123];

  it.each(invalidDirections)('should reject invalid initial direction: %s', (direction) => {
    const robot = createRobotConfig({
      initialDirection: direction as unknown as Direction,
    });

    const errors = validateRobotConfigs([robot], createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_INITIAL_DIRECTION',
      robotId: robot.id,
    });
  });

  it.each(invalidDirections)('should reject invalid home direction: %s', (direction) => {
    const robot = createRobotConfig({
      homeDirection: direction as unknown as Direction,
    });

    const errors = validateRobotConfigs([robot], createGrid());

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      code: 'INVALID_HOME_DIRECTION',
      robotId: robot.id,
    });
  });

  it('should return errors for both invalid directions', () => {
    const robot = createRobotConfig({
      initialDirection: 'NORTH' as Direction,
      homeDirection: 'SOUTH' as Direction,
    });

    const errors = validateRobotConfigs([robot], createGrid());

    expect(errors).toHaveLength(2);

    expect(errors.map((error) => error.code)).toEqual([
      'INVALID_INITIAL_DIRECTION',
      'INVALID_HOME_DIRECTION',
    ]);
  });

  it('should return multiple robot validation errors', () => {
    const robots = [
      createRobotConfig(),
      createRobotConfig({
        initialPosition: { x: -1, y: 0 },
        homePosition: { x: 0, y: 1 },
        initialDirection: 'NORTH' as Direction,
        homeDirection: 'SOUTH' as Direction,
      }),
    ];

    const errors = validateRobotConfigs(robots, createGrid());

    expect(errors).toHaveLength(5);

    expect(errors.map((error) => error.code)).toEqual([
      'DUPLICATE_ROBOT_ID',
      'INVALID_INITIAL_POSITION',
      'DUPLICATE_HOME_POSITION',
      'INVALID_INITIAL_DIRECTION',
      'INVALID_HOME_DIRECTION',
    ]);
  });
});
