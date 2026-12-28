import { z } from 'zod';

export const taskStatusSchema = z.enum(['queued', 'in_progress', 'completed', 'failed']);

export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const taskPhaseSchema = z.enum(['TO_PICKUP', 'LOADING', 'TO_DELIVERY', 'UNLOADING']);

export type TaskPhase = z.infer<typeof taskPhaseSchema>;

export const taskFailureReasonSchema = z.enum(['NO_PATH']);

export type TaskFailureReason = z.infer<typeof taskFailureReasonSchema>;

const taskBaseSchema = z.strictObject({
  id: z.string(),
  pickupStationId: z.string(),
  deliveryStationId: z.string(),
});

const queuedTaskSchema = taskBaseSchema.extend({
  status: z.literal('queued'),
  robotId: z.never().optional(),
  phase: z.never().optional(),
  remainingHandlingTicks: z.never().optional(),
  failureReason: z.never().optional(),
});

const movingTaskSchema = taskBaseSchema.extend({
  status: z.literal('in_progress'),
  robotId: z.string(),
  phase: taskPhaseSchema.extract(['TO_PICKUP', 'TO_DELIVERY']),
  remainingHandlingTicks: z.never().optional(),
  failureReason: z.never().optional(),
});

const handlingTaskSchema = taskBaseSchema.extend({
  status: z.literal('in_progress'),
  robotId: z.string(),
  phase: taskPhaseSchema.extract(['LOADING', 'UNLOADING']),
  remainingHandlingTicks: z.int().nonnegative(),
  failureReason: z.never().optional(),
});

const completedTaskSchema = taskBaseSchema.extend({
  status: z.literal('completed'),
  robotId: z.string(),
  phase: z.never().optional(),
  remainingHandlingTicks: z.never().optional(),
  failureReason: z.never().optional(),
});

const unassignedFailedTaskSchema = taskBaseSchema.extend({
  status: z.literal('failed'),
  robotId: z.never().optional(),
  phase: z.never().optional(),
  remainingHandlingTicks: z.never().optional(),
  failureReason: taskFailureReasonSchema,
});

const assignedFailedTaskSchema = taskBaseSchema.extend({
  status: z.literal('failed'),
  robotId: z.string(),
  phase: taskPhaseSchema.extract(['TO_PICKUP', 'TO_DELIVERY']),
  remainingHandlingTicks: z.never().optional(),
  failureReason: taskFailureReasonSchema,
});

export const taskSchema = z.union([
  queuedTaskSchema,
  movingTaskSchema,
  handlingTaskSchema,
  completedTaskSchema,
  unassignedFailedTaskSchema,
  assignedFailedTaskSchema,
]);

export type Task = z.infer<typeof taskSchema>;
