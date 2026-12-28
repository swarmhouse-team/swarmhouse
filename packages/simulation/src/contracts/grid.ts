import { z } from 'zod';

import { positionSchema } from './position';

export const stationConfigSchema = z.strictObject({
  id: z.string(),
  position: positionSchema,
});

export type StationConfig = z.infer<typeof stationConfigSchema>;

export const stationSchema = stationConfigSchema.extend({
  serviceCells: z.array(positionSchema).min(1).readonly(),
});

export type Station = z.infer<typeof stationSchema>;

const gridBaseSchema = z.strictObject({
  width: z.int().positive(),
  height: z.int().positive(),
  obstacles: z.array(positionSchema).readonly(),
});

export const gridConfigSchema = gridBaseSchema.extend({
  stations: z.array(stationConfigSchema).readonly(),
});

export type GridConfig = z.infer<typeof gridConfigSchema>;

export const gridSchema = gridBaseSchema.extend({
  stations: z.array(stationSchema).readonly(),
});

export type Grid = z.infer<typeof gridSchema>;
