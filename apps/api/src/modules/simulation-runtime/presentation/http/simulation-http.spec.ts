import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  apiErrorSchema,
  startSimulationResponseSchema,
  pauseSimulationResponseSchema,
  stopSimulationResponseSchema,
} from '@robots/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../../auth/auth.service';
import { AuthGuard } from '../../../../common/auth/auth.guard';
import { httpProviders } from '../../../../common/http/http.providers';

import {
  WarehouseForbiddenError,
  WarehouseNotFoundError,
  WarehouseMapNotFoundError,
} from '../../../warehouse/application/errors/application.errors';

import { StartSimulation } from '../../application/commands/start-simulation/start-simulation.use-case';
import { PauseSimulation } from '../../application/commands/pause-simulation/pause-simulation.use-case';
import { StopSimulation } from '../../application/commands/stop-simulation/stop-simulation.use-case';

import type {
  StartSimulationInput,
  StartSimulationResult,
} from '../../application/commands/start-simulation/start-simulation.types';

import type {
  PauseSimulationInput,
  PauseSimulationResult,
} from '../../application/commands/pause-simulation/pause-simulation.types';

import type {
  StopSimulationInput,
  StopSimulationResult,
} from '../../application/commands/stop-simulation/stop-simulation.types';

import {
  SimulationBusyError,
  SimulationInitializationError,
  SimulationInvalidTransitionError,
  SimulationRunnerStartError,
  SimulationStateConflictError,
  SimulationStateCorruptError,
  SimulationStoreUnavailableError,
} from '../../application/errors';

import { SimulationController } from './simulation.controller';

const WAREHOUSE_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '22222222-2222-7222-8222-222222222222';
const ACTOR_USER_ID = 'owner';

const VALID_TOKEN = 'valid-access-token';

const startExecute = vi.fn(async (input: StartSimulationInput): Promise<StartSimulationResult> => ({
  warehouseId: input.warehouseId,
  runId: RUN_ID,
  status: 'running',
}));

const pauseExecute = vi.fn(async (input: PauseSimulationInput): Promise<PauseSimulationResult> => ({
  warehouseId: input.warehouseId,
  runId: RUN_ID,
  status: 'paused',
}));

const stopExecute = vi.fn(async (input: StopSimulationInput): Promise<StopSimulationResult> => ({
  warehouseId: input.warehouseId,
  status: 'idle',
}));

const verifyAccessToken = vi.fn(async (token: string) => {
  if (token !== VALID_TOKEN) {
    throw new UnauthorizedException('Invalid access token');
  }

  return {
    sub: ACTOR_USER_ID,
    email: 'owner@example.org',
  };
});

const commands = [
  { command: 'start', execute: startExecute },
  { command: 'pause', execute: pauseExecute },
  { command: 'stop', execute: stopExecute },
] as const;

describe('simulation HTTP', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SimulationController],
      providers: [
        ...httpProviders,
        {
          provide: APP_GUARD,
          useClass: AuthGuard,
        },
        {
          provide: AuthService,
          useValue: { verifyAccessToken },
        },
        {
          provide: StartSimulation,
          useValue: { execute: startExecute },
        },
        {
          provide: PauseSimulation,
          useValue: { execute: pauseExecute },
        },
        {
          provide: StopSimulation,
          useValue: { execute: stopExecute },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');

    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  function path(command: string, warehouseId = WAREHOUSE_ID): string {
    return `/api/warehouses/${warehouseId}/simulation/${command}`;
  }

  function asOwner() {
    return request.agent(app.getHttpServer()).set('Authorization', `Bearer ${VALID_TOKEN}`);
  }

  function expectNoUseCasesCalled(): void {
    expect(startExecute).not.toHaveBeenCalled();
    expect(pauseExecute).not.toHaveBeenCalled();
    expect(stopExecute).not.toHaveBeenCalled();
  }

  describe('successful responses', () => {
    it('starts a simulation', async () => {
      const response = await asOwner().post(path('start'));

      expect(response.status).toBe(200);

      expect(startSimulationResponseSchema.parse(response.body)).toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: RUN_ID,
        status: 'running',
      });

      expect(startExecute).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        actorUserId: ACTOR_USER_ID,
      });

      expect(pauseExecute).not.toHaveBeenCalled();
      expect(stopExecute).not.toHaveBeenCalled();
    });

    it('pauses a simulation', async () => {
      const response = await asOwner().post(path('pause'));

      expect(response.status).toBe(200);

      expect(pauseSimulationResponseSchema.parse(response.body)).toEqual({
        warehouseId: WAREHOUSE_ID,
        runId: RUN_ID,
        status: 'paused',
      });

      expect(pauseExecute).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        actorUserId: ACTOR_USER_ID,
      });

      expect(startExecute).not.toHaveBeenCalled();
      expect(stopExecute).not.toHaveBeenCalled();
    });

    it('stops a simulation', async () => {
      const response = await asOwner().post(path('stop'));

      expect(response.status).toBe(200);

      expect(stopSimulationResponseSchema.parse(response.body)).toEqual({
        warehouseId: WAREHOUSE_ID,
        status: 'idle',
      });

      expect(stopExecute).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        actorUserId: ACTOR_USER_ID,
      });

      expect(startExecute).not.toHaveBeenCalled();
      expect(pauseExecute).not.toHaveBeenCalled();
    });

    it('does not trust actor or warehouse IDs from the request body', async () => {
      const response = await asOwner().post(path('start')).send({
        actorUserId: 'another-user',
        warehouseId: RUN_ID,
      });

      expect(response.status).toBe(200);

      expect(startExecute).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        actorUserId: ACTOR_USER_ID,
      });
    });
  });

  describe.each(commands)('$command endpoint', ({ command, execute }) => {
    it('returns 401 without authorization', async () => {
      const response = await request(app.getHttpServer()).post(path(command));

      expect(response.status).toBe(401);
      expect(apiErrorSchema.parse(response.body).code).toBe('UNAUTHORIZED');

      expect(verifyAccessToken).not.toHaveBeenCalled();
      expectNoUseCasesCalled();
    });

    it('returns 401 with an invalid access token', async () => {
      const response = await request(app.getHttpServer())
        .post(path(command))
        .set('Authorization', 'Bearer invalid-token');

      expect(response.status).toBe(401);
      expect(apiErrorSchema.parse(response.body).code).toBe('UNAUTHORIZED');

      expect(verifyAccessToken).toHaveBeenCalledWith('invalid-token');
      expectNoUseCasesCalled();
    });

    it('returns 400 for an invalid warehouse UUID', async () => {
      const response = await asOwner().post(path(command, 'not-a-uuid'));

      expect(response.status).toBe(400);
      expect(apiErrorSchema.parse(response.body).code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.details)).toBe(true);

      expectNoUseCasesCalled();
    });

    it.each([
      {
        title: 'warehouse access denied',
        error: new WarehouseForbiddenError(),
        status: 403,
        code: 'FORBIDDEN',
        message: 'Warehouse owner role required',
      },
      {
        title: 'warehouse not found',
        error: new WarehouseNotFoundError({
          warehouseId: WAREHOUSE_ID,
        }),
        status: 404,
        code: 'WAREHOUSE_NOT_FOUND',
        message: 'Warehouse was not found',
      },
      {
        title: 'simulation busy',
        error: new SimulationBusyError(WAREHOUSE_ID),
        status: 409,
        code: 'SIMULATION_BUSY',
        message: 'Simulation is busy',
      },
      {
        title: 'state conflict',
        error: new SimulationStateConflictError(WAREHOUSE_ID, 'conflict'),
        status: 409,
        code: 'SIMULATION_STATE_CONFLICT',
        message: 'Simulation state update conflict',
      },
      {
        title: 'lock lost',
        error: new SimulationStateConflictError(WAREHOUSE_ID, 'lock-lost'),
        status: 409,
        code: 'SIMULATION_STATE_CONFLICT',
        message: 'Simulation state update conflict',
      },
      {
        title: 'corrupted state',
        error: new SimulationStateCorruptError('Sensitive stored state details'),
        status: 500,
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
      {
        title: 'store unavailable',
        error: new SimulationStoreUnavailableError(
          'Sensitive Redis connection details',
          new Error('Internal Redis diagnostic'),
        ),
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Simulation state store is unavailable',
      },
    ])('$title returns $status', async ({ error, status, code, message }) => {
      execute.mockRejectedValueOnce(error);

      const response = await asOwner().post(path(command));

      expect(response.status).toBe(status);
      expect(apiErrorSchema.parse(response.body)).toEqual({
        code,
        message,
      });

      expect(response.body).toEqual({ code, message });

      expect(execute).toHaveBeenCalledExactlyOnceWith({
        warehouseId: WAREHOUSE_ID,
        actorUserId: ACTOR_USER_ID,
      });
    });
  });

  describe('command-specific errors', () => {
    it('returns 404 when the warehouse map is missing', async () => {
      startExecute.mockRejectedValueOnce(
        new WarehouseMapNotFoundError({
          warehouseId: WAREHOUSE_ID,
        }),
      );

      const response = await asOwner().post(path('start'));

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        code: 'MAP_NOT_FOUND',
        message: 'Warehouse map was not found',
      });
    });

    it('returns 422 when initialization fails', async () => {
      startExecute.mockRejectedValueOnce(new SimulationInitializationError(WAREHOUSE_ID));

      const response = await asOwner().post(path('start'));

      expect(response.status).toBe(422);
      expect(response.body).toEqual({
        code: 'SIMULATION_INITIALIZATION_FAILED',
        message: 'Simulation initialization failed',
      });
    });

    it('returns a safe 500 when the runner fails to start', async () => {
      startExecute.mockRejectedValueOnce(new SimulationRunnerStartError(WAREHOUSE_ID));

      const response = await asOwner().post(path('start'));

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      });
    });

    it('returns 409 when starting a simulation in error status', async () => {
      startExecute.mockRejectedValueOnce(
        new SimulationInvalidTransitionError(WAREHOUSE_ID, 'start', 'error'),
      );

      const response = await asOwner().post(path('start'));

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        code: 'SIMULATION_INVALID_TRANSITION',
        message: 'Cannot start simulation in error status',
      });
    });

    it('returns 409 when pausing an idle simulation', async () => {
      pauseExecute.mockRejectedValueOnce(
        new SimulationInvalidTransitionError(WAREHOUSE_ID, 'pause', 'idle'),
      );

      const response = await asOwner().post(path('pause'));

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        code: 'SIMULATION_INVALID_TRANSITION',
        message: 'Cannot pause simulation in idle status',
      });
    });

    it('does not expose unexpected internal errors', async () => {
      stopExecute.mockRejectedValueOnce(new Error('Sensitive internal diagnostic'));

      const response = await asOwner().post(path('stop'));

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      });
    });
  });
});
