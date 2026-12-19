import { describe, expect, it } from 'vitest';

import { mapThrownError } from '../../../../common/http/map-thrown-error';

import {
  SimulationBusyError,
  SimulationInitializationError,
  SimulationInvalidTransitionError,
  SimulationRunnerStartError,
  SimulationStateConflictError,
  SimulationStateCorruptError,
  SimulationStoreUnavailableError,
} from '../../application/errors';

describe('Simulation HTTP error mapping', () => {
  const warehouseId = 'warehouse-1';

  it('maps a busy simulation to 409', () => {
    const error = new SimulationBusyError(warehouseId);

    expect(mapThrownError(error)).toEqual({
      status: 409,
      body: {
        code: 'SIMULATION_BUSY',
        message: 'Simulation is busy',
      },
    });
  });

  it('maps an initialization failure to 422', () => {
    const error = new SimulationInitializationError(warehouseId);

    expect(mapThrownError(error)).toEqual({
      status: 422,
      body: {
        code: 'SIMULATION_INITIALIZATION_FAILED',
        message: 'Simulation initialization failed',
      },
    });
  });

  it('maps an invalid transition to 409', () => {
    const error = new SimulationInvalidTransitionError(warehouseId, 'pause', 'idle');

    expect(mapThrownError(error)).toEqual({
      status: 409,
      body: {
        code: 'SIMULATION_INVALID_TRANSITION',
        message: 'Cannot pause simulation in idle status',
      },
    });
  });

  it.each(['conflict', 'lock-lost'] as const)(
    'maps a state conflict (%s) to 409 without exposing its reason',
    (reason) => {
      const error = new SimulationStateConflictError(warehouseId, reason);

      expect(mapThrownError(error)).toEqual({
        status: 409,
        body: {
          code: 'SIMULATION_STATE_CONFLICT',
          message: 'Simulation state update conflict',
        },
      });
    },
  );

  it('maps a runner start failure to a generic 500', () => {
    const error = new SimulationRunnerStartError(warehouseId);

    expect(mapThrownError(error)).toEqual({
      status: 500,
      body: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
      log: {
        errorClass: 'SimulationRunnerStartError',
        warehouseId,
      },
    });
  });

  it('does not expose corrupted state details', () => {
    const error = new SimulationStateCorruptError('Sensitive stored state details');

    expect(mapThrownError(error)).toEqual({
      status: 500,
      body: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
      log: {
        errorClass: 'SimulationStateCorruptError',
      },
    });
  });

  it('maps store unavailability to 503 without exposing Redis details', () => {
    const originalError = new Error('Sensitive Redis connection details');

    const error = new SimulationStoreUnavailableError('Internal Redis error', originalError);

    expect(mapThrownError(error)).toEqual({
      status: 503,
      body: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Simulation state store is unavailable',
      },
    });
  });
});
