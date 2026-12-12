import { z } from 'zod';

import type { SimulationExecution } from '../../../application/ports';

export type SimulationExecutionStoppedEvent = Readonly<
  SimulationExecution & {
    type: 'SIMULATION_EXECUTION_STOPPED';
  }
>;

const identifierSchema = z
  .string()
  .refine((value) => value.trim().length > 0, 'Identifier must not be empty');

const simulationExecutionStoppedEventSchema = z
  .object({
    type: z.literal('SIMULATION_EXECUTION_STOPPED'),
    warehouseId: identifierSchema,
    id: identifierSchema,
    executionId: identifierSchema,
    ownerInstanceId: identifierSchema,
  })
  .strict();

export function parseSimulationExecutionStoppedEvent(
  message: string,
): SimulationExecutionStoppedEvent | null {
  let payload: unknown;

  try {
    payload = JSON.parse(message);
  } catch {
    return null;
  }

  const result = simulationExecutionStoppedEventSchema.safeParse(payload);

  return result.success ? result.data : null;
}
