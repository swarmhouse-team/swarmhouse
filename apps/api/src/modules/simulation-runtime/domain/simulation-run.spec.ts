import { describe, expect, it } from 'vitest';

import type { SimulationState } from '@robots/simulation';

import {
  simulationRunSchema,
  simulationRunStatusSchema,
  simulationStatusSchema,
} from './simulation-run';

const state: SimulationState = {
  tick: 0,
  config: {
    cargoHandlingTicks: 3,
    maxSearchTicks: 30,
  },
  grid: {
    width: 5,
    height: 5,
    obstacles: [],
    stations: [],
  },
  robotConfigs: [],
  robots: [],
  routes: [],
  tasks: [],
};

const baseRun = {
  id: 'run-1',
  warehouseId: 'warehouse-1',
  state,
};

const runningRun = {
  ...baseRun,
  status: 'running',
  executionId: 'execution-1',
  ownerInstanceId: 'instance-1',
};

const pausedRun = {
  ...baseRun,
  status: 'paused',
};

describe('simulationRunStatusSchema', () => {
  it.each(['running', 'paused'])('accepts persisted status %s', (status) => {
    expect(simulationRunStatusSchema.parse(status)).toBe(status);
  });

  it.each(['stopped', 'idle', 'fault', 'busy', null])(
    'rejects invalid persisted status %s',
    (status) => {
      expect(simulationRunStatusSchema.safeParse(status).success).toBe(false);
    },
  );
});

describe('simulationStatusSchema', () => {
  it.each(['stopped', 'running', 'paused'])('accepts simulation status %s', (status) => {
    expect(simulationStatusSchema.parse(status)).toBe(status);
  });

  it.each(['idle', 'busy', 'fault', 'waiting', null])(
    'rejects invalid simulation status %s',
    (status) => {
      expect(simulationStatusSchema.safeParse(status).success).toBe(false);
    },
  );
});

describe('simulationRunSchema', () => {
  it('accepts a running simulation', () => {
    expect(simulationRunSchema.parse(runningRun)).toEqual(runningRun);
  });

  it('accepts a paused simulation', () => {
    expect(simulationRunSchema.parse(pausedRun)).toEqual(pausedRun);
  });

  it('rejects stopped simulation as a persisted run', () => {
    expect(
      simulationRunSchema.safeParse({
        ...baseRun,
        status: 'stopped',
      }).success,
    ).toBe(false);
  });

  it('rejects running simulation without executionId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...runningRun,
        executionId: undefined,
      }).success,
    ).toBe(false);
  });

  it('rejects running simulation without ownerInstanceId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...runningRun,
        ownerInstanceId: undefined,
      }).success,
    ).toBe(false);
  });

  it('rejects paused simulation with executionId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...pausedRun,
        executionId: 'execution-1',
      }).success,
    ).toBe(false);
  });

  it('rejects paused simulation with ownerInstanceId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...pausedRun,
        ownerInstanceId: 'instance-1',
      }).success,
    ).toBe(false);
  });

  it.each(['id', 'warehouseId', 'executionId', 'ownerInstanceId'] as const)(
    'rejects empty %s',
    (field) => {
      expect(
        simulationRunSchema.safeParse({
          ...runningRun,
          [field]: '',
        }).success,
      ).toBe(false);
    },
  );

  it('rejects invalid simulation state', () => {
    expect(
      simulationRunSchema.safeParse({
        ...runningRun,
        state: {
          ...state,
          tick: -1,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects missing simulation state', () => {
    expect(
      simulationRunSchema.safeParse({
        ...runningRun,
        state: undefined,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown fields', () => {
    expect(
      simulationRunSchema.safeParse({
        ...runningRun,
        unexpected: true,
      }).success,
    ).toBe(false);
  });

  it.each([runningRun, pausedRun])('restores serialized simulation run', (run) => {
    const decoded: unknown = JSON.parse(JSON.stringify(run));

    expect(simulationRunSchema.parse(decoded)).toEqual(run);
  });
});
