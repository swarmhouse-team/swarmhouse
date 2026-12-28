import { z } from 'zod';

import { positionSchema } from './position';

export const directionSchema = z.enum(['UP', 'RIGHT', 'DOWN', 'LEFT']);

export type Direction = z.infer<typeof directionSchema>;

export const robotConfigSchema = z.strictObject({
  id: z.string(),
  name: z.string(),

  initialPosition: positionSchema,
  initialDirection: directionSchema,

  homePosition: positionSchema,
  homeDirection: directionSchema,
});

export type RobotConfig = z.infer<typeof robotConfigSchema>;

export const robotStatusSchema = z.enum(['idle', 'busy', 'waiting', 'fault']);

export type RobotStatus = z.infer<typeof robotStatusSchema>;

export const robotWaitingReasonSchema = z.enum(['WAITING_FOR_PATH', 'BLOCKED']);

export type RobotWaitingReason = z.infer<typeof robotWaitingReasonSchema>;

const robotStateBaseSchema = z.strictObject({
  id: z.string(),
  position: positionSchema,
  direction: directionSchema,
});

export const robotStateSchema = z.discriminatedUnion('status', [
  robotStateBaseSchema.extend({
    status: robotStatusSchema.exclude(['waiting']),
    waitingReason: z.never().optional(),
  }),

  robotStateBaseSchema.extend({
    status: z.literal('waiting'),
    waitingReason: robotWaitingReasonSchema,
  }),
]);

export type RobotState = z.infer<typeof robotStateSchema>;
