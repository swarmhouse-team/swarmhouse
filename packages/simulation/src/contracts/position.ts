import type { z } from 'zod';

import { warehouseMapCellSchema } from '@robots/shared';

export const positionSchema = warehouseMapCellSchema;

export type Position = z.infer<typeof positionSchema>;
