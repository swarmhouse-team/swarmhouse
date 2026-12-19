import { z } from 'zod';

import { API_ERROR_CODES } from '../api-error';
import { warehousePathParamsSchema } from './warehouse';

export const simulationStatusSchema = z.enum(['idle', 'running', 'paused', 'error', 'interrupted']);

export type SimulationStatus = z.infer<typeof simulationStatusSchema>;

export const startSimulationResponseSchema = warehousePathParamsSchema.extend({
  runId: z.uuid(),
  status: z.literal('running'),
});

export type StartSimulationResponse = z.infer<typeof startSimulationResponseSchema>;

export const pauseSimulationResponseSchema = warehousePathParamsSchema.extend({
  runId: z.uuid(),
  status: z.literal('paused'),
});

export type PauseSimulationResponse = z.infer<typeof pauseSimulationResponseSchema>;

export const stopSimulationResponseSchema = warehousePathParamsSchema.extend({
  status: z.literal('idle'),
});

export type StopSimulationResponse = z.infer<typeof stopSimulationResponseSchema>;

export const SIMULATION_HTTP_ERROR_CODES = {
  VALIDATION_ERROR: API_ERROR_CODES.VALIDATION_ERROR,
  BAD_REQUEST: API_ERROR_CODES.BAD_REQUEST,
  UNAUTHORIZED: API_ERROR_CODES.UNAUTHORIZED,
  FORBIDDEN: API_ERROR_CODES.FORBIDDEN,
  WAREHOUSE_NOT_FOUND: 'WAREHOUSE_NOT_FOUND',
  MAP_NOT_FOUND: 'MAP_NOT_FOUND',
  SIMULATION_BUSY: 'SIMULATION_BUSY',
  SIMULATION_INVALID_TRANSITION: 'SIMULATION_INVALID_TRANSITION',
  SIMULATION_STATE_CONFLICT: 'SIMULATION_STATE_CONFLICT',
  SIMULATION_INITIALIZATION_FAILED: 'SIMULATION_INITIALIZATION_FAILED',
  SERVICE_UNAVAILABLE: API_ERROR_CODES.SERVICE_UNAVAILABLE,
  INTERNAL_ERROR: API_ERROR_CODES.INTERNAL_ERROR,
} as const;

export type SimulationHttpErrorCode =
  (typeof SIMULATION_HTTP_ERROR_CODES)[keyof typeof SIMULATION_HTTP_ERROR_CODES];
