import { z } from 'zod';

import { simulationStateSchema } from '@robots/simulation';
import { simulationStatusSchema } from '@robots/shared';

export { simulationStatusSchema };
export type { SimulationStatus } from '@robots/shared';

export const simulationRunStatusSchema = simulationStatusSchema.exclude(['idle']);

export type SimulationRunStatus = z.infer<typeof simulationRunStatusSchema>;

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

export const interruptedSimulationRunSchema = simulationRunBaseSchema.extend({
  status: z.literal('interrupted'),
});

export type InterruptedSimulationRun = Readonly<z.infer<typeof interruptedSimulationRunSchema>>;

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
  interruptedSimulationRunSchema,
]);

export type SimulationRun = Readonly<z.infer<typeof simulationRunSchema>>;
