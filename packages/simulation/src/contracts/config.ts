import { z } from 'zod';

export const simulationConfigSchema = z.strictObject({
  cargoHandlingTicks: z.int().positive(),
  maxSearchTicks: z.int().positive(),
});

export type SimulationConfig = z.infer<typeof simulationConfigSchema>;
