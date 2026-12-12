import { z } from 'zod';

import { simulationStateSchema } from '@robots/simulation';

export const simulationRunStatusSchema = z.enum(['running', 'paused', 'error']);

export type SimulationRunStatus = z.infer<typeof simulationRunStatusSchema>;

export const simulationStatusSchema = z.enum(['idle', ...simulationRunStatusSchema.options]);

export type SimulationStatus = z.infer<typeof simulationStatusSchema>;

const simulationRunBaseSchema = z.strictObject({
  id: z.string().min(1),
  warehouseId: z.string().min(1),
  state: simulationStateSchema,
});

export const runningSimulationRunSchema = simulationRunBaseSchema.extend({
  status: z.literal('running'),
  executionId: z.string().min(1),
  ownerInstanceId: z.string().min(1),
});

export type RunningSimulationRun = Readonly<z.infer<typeof runningSimulationRunSchema>>;

export const pausedSimulationRunSchema = simulationRunBaseSchema.extend({
  status: z.literal('paused'),
});

export type PausedSimulationRun = Readonly<z.infer<typeof pausedSimulationRunSchema>>;

export const simulationRunErrorSchema = z.strictObject({
  code: z.string().min(1),
  message: z.string().min(1),
  tick: z.number().int().positive(),
});

export type SimulationRunError = Readonly<z.infer<typeof simulationRunErrorSchema>>;

export const errorSimulationRunSchema = simulationRunBaseSchema.extend({
  status: z.literal('error'),
  error: simulationRunErrorSchema,
});

export type ErrorSimulationRun = Readonly<z.infer<typeof errorSimulationRunSchema>>;

export const simulationRunSchema = z.discriminatedUnion('status', [
  runningSimulationRunSchema,
  pausedSimulationRunSchema,
  errorSimulationRunSchema,
]);

export type SimulationRun = Readonly<z.infer<typeof simulationRunSchema>>;
