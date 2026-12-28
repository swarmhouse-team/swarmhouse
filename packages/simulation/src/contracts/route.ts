import { z } from 'zod';

import { positionSchema } from './position';
import { directionSchema } from './robot';

export const robotActionSchema = z.enum(['FORWARD', 'TURN_LEFT', 'TURN_RIGHT', 'WAIT']);

export type RobotAction = z.infer<typeof robotActionSchema>;

export const routeStepSchema = z.strictObject({
  tick: z.int().nonnegative(),
  action: robotActionSchema,
  position: positionSchema,
  direction: directionSchema,
});

export type RouteStep = z.infer<typeof routeStepSchema>;

export const robotRouteSchema = z.strictObject({
  robotId: z.string(),
  startTick: z.int().nonnegative(),
  steps: z.array(routeStepSchema).readonly(),
});

export type RobotRoute = z.infer<typeof robotRouteSchema>;
