import { z } from 'zod';

import { positionSchema } from './position';

export const stationSchema = z.strictObject({
  id: z.string(),
  serviceCells: z.array(positionSchema).min(1).readonly(),
});

export type Station = z.infer<typeof stationSchema>;

export const gridSchema = z.strictObject({
  width: z.int().positive(),
  height: z.int().positive(),
  obstacles: z.array(positionSchema).readonly(),
  stations: z.array(stationSchema).readonly(),
});

export type Grid = z.infer<typeof gridSchema>;
