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
const interruptedRun = {
  ...baseRun,
  status: 'interrupted',
};

const errorRun = {
  ...baseRun,
  status: 'error',
  error: {
    code: 'ROBOT_COLLISION',
    message: 'Robot collision detected',
    tick: 1,
  },
};

describe('simulationRunStatusSchema', () => {
  it.each(['running', 'paused', 'error', 'interrupted'])(
    'accepts persisted status %s',
    (status) => {
      expect(simulationRunStatusSchema.parse(status)).toBe(status);
    },
  );

  it.each(['stopped', 'idle', 'fault', 'busy', null])(
    'rejects invalid persisted status %s',
    (status) => {
      expect(simulationRunStatusSchema.safeParse(status).success).toBe(false);
    },
  );
});

describe('simulationStatusSchema', () => {
  it.each(['idle', 'running', 'paused', 'error', 'interrupted'])(
    'accepts simulation status %s',
    (status) => {
      expect(simulationStatusSchema.parse(status)).toBe(status);
    },
  );

  it.each(['stopped', 'busy', 'fault', 'waiting', null])(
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
  it('accepts an interrupted simulation', () => {
    expect(simulationRunSchema.parse(interruptedRun)).toEqual(interruptedRun);
  });

  it('rejects interrupted simulation with executionId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...interruptedRun,
        executionId: 'execution-1',
      }).success,
    ).toBe(false);
  });

  it('rejects interrupted simulation with ownerInstanceId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...interruptedRun,
        ownerInstanceId: 'instance-1',
      }).success,
    ).toBe(false);
  });

  it('rejects interrupted simulation with error details', () => {
    expect(
      simulationRunSchema.safeParse({
        ...interruptedRun,
        error: errorRun.error,
      }).success,
    ).toBe(false);
  });
  it('accepts a simulation in error state', () => {
    expect(simulationRunSchema.parse(errorRun)).toEqual(errorRun);
  });

  it.each(['idle', 'stopped'])('rejects %s simulation as a persisted run', (status) => {
    expect(
      simulationRunSchema.safeParse({
        ...baseRun,
        status,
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

  it('rejects error simulation with executionId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        executionId: 'execution-1',
      }).success,
    ).toBe(false);
  });

  it('rejects error simulation with ownerInstanceId', () => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        ownerInstanceId: 'instance-1',
      }).success,
    ).toBe(false);
  });

  it('rejects error simulation without error details', () => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        error: undefined,
      }).success,
    ).toBe(false);
  });

  it.each(['code', 'message', 'tick'] as const)('rejects error details without %s', (field) => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        error: {
          ...errorRun.error,
          [field]: undefined,
        },
      }).success,
    ).toBe(false);
  });

  it.each(['code', 'message'] as const)('rejects empty error %s', (field) => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        error: {
          ...errorRun.error,
          [field]: '',
        },
      }).success,
    ).toBe(false);
  });

  it.each([0, -1, 1.5, '1', null, NaN, Infinity])('rejects invalid error tick %s', (tick) => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        error: {
          ...errorRun.error,
          tick,
        },
      }).success,
    ).toBe(false);
  });

  it('rejects unknown fields in error details', () => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        error: {
          ...errorRun.error,
          stack: 'internal stack trace',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects running simulation with error details', () => {
    expect(
      simulationRunSchema.safeParse({
        ...runningRun,
        error: errorRun.error,
      }).success,
    ).toBe(false);
  });

  it('rejects paused simulation with error details', () => {
    expect(
      simulationRunSchema.safeParse({
        ...pausedRun,
        error: errorRun.error,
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

  it('rejects invalid simulation state in error run', () => {
    expect(
      simulationRunSchema.safeParse({
        ...errorRun,
        state: {
          ...state,
          tick: -1,
        },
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

  it.each([runningRun, pausedRun, errorRun, interruptedRun])(
    'restores serialized simulation run',
    (run) => {
      const decoded: unknown = JSON.parse(JSON.stringify(run));

      expect(simulationRunSchema.parse(decoded)).toEqual(run);
    },
  );
});
