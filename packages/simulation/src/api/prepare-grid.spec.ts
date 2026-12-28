import { describe, expect, it } from 'vitest';

import type { GridConfig, RobotConfig } from '../contracts';
import type { SimulationInitErrorCode } from './types';

import { createSimulation } from './createSimulation';
import { prepareGrid } from './prepare-grid';

function makeGrid(overrides: Partial<GridConfig> = {}): GridConfig {
  return {
    width: 5,
    height: 5,
    obstacles: [],
    stations: [{ id: 'station-1', position: { x: 2, y: 2 } }],
    ...overrides,
  };
}

function initialize(grid: GridConfig, robotConfigs: readonly RobotConfig[] = []) {
  return createSimulation({
    grid,
    robotConfigs,
    config: { cargoHandlingTicks: 2, maxSearchTicks: 30 },
  });
}

function expectError(grid: GridConfig, code: SimulationInitErrorCode) {
  const result = initialize(grid);

  expect(result.success).toBe(false);
  if (result.success) throw new Error('Expected initialization to fail');
  expect(result.errors.map((error) => error.code)).toContain(code);
}

describe('prepareGrid', () => {
  it('creates exactly four orthogonal service cells for an interior station', () => {
    const result = prepareGrid(makeGrid());

    expect(result.stations).toEqual([
      {
        id: 'station-1',
        position: { x: 2, y: 2 },
        serviceCells: [
          { x: 2, y: 1 },
          { x: 3, y: 2 },
          { x: 2, y: 3 },
          { x: 1, y: 2 },
        ],
      },
    ]);
    expect(result.obstacles).toEqual([{ x: 2, y: 2 }]);
  });

  it.each([
    {
      position: { x: 0, y: 0 },
      expected: [
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ],
    },
    {
      position: { x: 4, y: 0 },
      expected: [
        { x: 4, y: 1 },
        { x: 3, y: 0 },
      ],
    },
    {
      position: { x: 4, y: 4 },
      expected: [
        { x: 4, y: 3 },
        { x: 3, y: 4 },
      ],
    },
    {
      position: { x: 0, y: 4 },
      expected: [
        { x: 0, y: 3 },
        { x: 1, y: 4 },
      ],
    },
    {
      position: { x: 2, y: 0 },
      expected: [
        { x: 3, y: 0 },
        { x: 2, y: 1 },
        { x: 1, y: 0 },
      ],
    },
  ])('excludes cells outside the map at $position', ({ position, expected }) => {
    const grid = prepareGrid(makeGrid({ stations: [{ id: 's', position }] }));
    expect(grid.stations[0].serviceCells).toEqual(expected);
  });

  it('excludes obstacles without losing the remaining neighbors', () => {
    const obstacles = [
      { x: 2, y: 1 },
      { x: 1, y: 2 },
    ];
    const grid = prepareGrid(makeGrid({ obstacles }));

    expect(grid.stations[0].serviceCells).toEqual([
      { x: 3, y: 2 },
      { x: 2, y: 3 },
    ]);
    expect(grid.obstacles).toEqual([...obstacles, { x: 2, y: 2 }]);
  });

  it('excludes neighboring stations regardless of their input order', () => {
    const first = { id: 'a', position: { x: 2, y: 2 } };
    const second = { id: 'b', position: { x: 3, y: 2 } };

    for (const stations of [
      [first, second],
      [second, first],
    ]) {
      const grid = prepareGrid(makeGrid({ stations }));
      const a = grid.stations.find((station) => station.id === 'a');
      const b = grid.stations.find((station) => station.id === 'b');

      expect(a?.serviceCells).toEqual([
        { x: 2, y: 1 },
        { x: 2, y: 3 },
        { x: 1, y: 2 },
      ]);
      expect(b?.serviceCells).toEqual([
        { x: 3, y: 1 },
        { x: 4, y: 2 },
        { x: 3, y: 3 },
      ]);
      expect(grid.obstacles).toContainEqual(first.position);
      expect(grid.obstacles).toContainEqual(second.position);
    }
  });

  it('allows different stations to share a free service cell', () => {
    const grid = prepareGrid(
      makeGrid({
        stations: [
          { id: 'a', position: { x: 1, y: 2 } },
          { id: 'b', position: { x: 3, y: 2 } },
        ],
      }),
    );

    expect(grid.stations[0].serviceCells).toContainEqual({ x: 2, y: 2 });
    expect(grid.stations[1].serviceCells).toContainEqual({ x: 2, y: 2 });
  });

  it('keeps an empty station list and independent obstacle objects', () => {
    const config = makeGrid({ obstacles: [{ x: 0, y: 0 }], stations: [] });
    const grid = prepareGrid(config);

    expect(grid).toEqual(config);
    expect(grid).not.toBe(config);
    expect(grid.obstacles).not.toBe(config.obstacles);
    expect(grid.obstacles[0]).not.toBe(config.obstacles[0]);
    expect(grid.stations).not.toBe(config.stations);
  });
});

describe('createSimulation physical station validation', () => {
  it.each([
    { x: -1, y: 2 },
    { x: 2, y: -1 },
    { x: 5, y: 2 },
    { x: 2, y: 5 },
    { x: 1.5, y: 2 },
    { x: 2, y: 1.5 },
    { x: NaN, y: 2 },
    { x: 2, y: Infinity },
  ])('rejects invalid station position %j', (position) => {
    expectError(makeGrid({ stations: [{ id: 's', position }] }), 'INVALID_STATION_POSITION');
  });

  it('rejects stations with the same physical position', () => {
    expectError(
      makeGrid({
        stations: [
          { id: 'a', position: { x: 2, y: 2 } },
          { id: 'b', position: { x: 2, y: 2 } },
        ],
      }),
      'DUPLICATE_STATION_POSITION',
    );
  });

  it('rejects duplicate station identifiers', () => {
    expectError(
      makeGrid({
        stations: [
          { id: 'a', position: { x: 1, y: 2 } },
          { id: 'a', position: { x: 3, y: 2 } },
        ],
      }),
      'DUPLICATE_STATION_ID',
    );
  });

  it('rejects a station on an obstacle', () => {
    expectError(makeGrid({ obstacles: [{ x: 2, y: 2 }] }), 'STATION_OBSTACLE_COLLISION');
  });

  it('rejects a station with no accessible service cells', () => {
    expectError(
      makeGrid({
        obstacles: [
          { x: 2, y: 1 },
          { x: 3, y: 2 },
          { x: 2, y: 3 },
          { x: 1, y: 2 },
        ],
      }),
      'INVALID_SERVICE_CELL',
    );
  });

  it('rejects a station on a one-cell map', () => {
    expectError(
      makeGrid({ width: 1, height: 1, stations: [{ id: 's', position: { x: 0, y: 0 } }] }),
      'INVALID_SERVICE_CELL',
    );
  });

  const robot: RobotConfig = {
    id: 'r',
    name: 'Robot',
    initialPosition: { x: 0, y: 0 },
    initialDirection: 'UP',
    homePosition: { x: 0, y: 0 },
    homeDirection: 'UP',
  };

  it('rejects initial and home positions on a physical station', () => {
    const result = initialize(makeGrid(), [
      {
        ...robot,
        initialPosition: { x: 2, y: 2 },
        homePosition: { x: 2, y: 2 },
      },
    ]);

    expect(result.success).toBe(false);
    if (result.success) throw new Error('Expected initialization to fail');
    expect(result.errors.map(({ code }) => code)).toEqual([
      'INVALID_INITIAL_POSITION',
      'INVALID_HOME_POSITION',
    ]);
  });

  it('does not exclude a service cell occupied by a robot', () => {
    const result = initialize(makeGrid(), [{ ...robot, initialPosition: { x: 2, y: 1 } }]);

    expect(result.success).toBe(true);
    if (!result.success) throw new Error('Expected initialization to succeed');
    expect(result.state.grid.stations[0].serviceCells).toContainEqual({ x: 2, y: 1 });
  });
});
