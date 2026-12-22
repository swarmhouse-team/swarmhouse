import { z } from 'zod';

import { API_ERROR_CODES } from '../api-error';

const idSchema = z.string().min(1);

function rejectSameStations(
  fromStationId: string,
  toStationId: string,
  ctx: z.RefinementCtx,
): void {
  if (fromStationId === toStationId) {
    ctx.addIssue({
      code: 'custom',
      params: { apiCode: API_ERROR_CODES.TASK_SAME_STATIONS },
      message: 'Source and destination stations must differ',
      path: ['toStationId'],
    });
  }
}

export const taskSchema = z
  .object({
    id: z.uuid(),
    position: z.int().nonnegative(),
    warehouseId: idSchema,
    fromStationId: idSchema,
    toStationId: idSchema,
    fromStationName: z.string().trim().min(1),
    toStationName: z.string().trim().min(1),
    createdBy: idSchema,
    createdAt: z.iso.datetime(),
  })
  .superRefine((task, ctx) => {
    rejectSameStations(task.fromStationId, task.toStationId, ctx);
  });

export type Task = z.infer<typeof taskSchema>;

export const createTaskRequestSchema = z
  .object({
    fromStationId: idSchema,
    toStationId: idSchema,
    idempotencyKey: z.string().max(128).regex(/\S/),
  })
  .superRefine((request, ctx) => {
    rejectSameStations(request.fromStationId, request.toStationId, ctx);
  });

export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

export const createTaskResponseSchema = taskSchema;
export type CreateTaskResponse = z.infer<typeof createTaskResponseSchema>;

export const listTasksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const listTasksResponseSchema = z.object({
  items: z.array(taskSchema),
  total: z.int().min(0),
});

export type ListTasksResponse = z.infer<typeof listTasksResponseSchema>;

export const taskCollectionParamsSchema = z.strictObject({ id: z.uuid() });
export const taskPathParamsSchema = taskCollectionParamsSchema.extend({ taskId: z.uuid() });

export const reorderTasksRequestSchema = z
  .strictObject({
    offset: z.int().nonnegative().optional(),
    taskIds: z
      .array(z.uuid().toLowerCase())
      .refine((ids) => new Set(ids).size === ids.length, { message: 'Task IDs must be unique' }),
  })
  .refine(
    ({ offset, taskIds }) => offset === undefined || (taskIds.length > 0 && taskIds.length <= 100),
    { path: ['taskIds'], message: 'A page must contain 1 to 100 task IDs' },
  );
export type ReorderTasksRequest = z.infer<typeof reorderTasksRequestSchema>;
export const reorderTasksResponseSchema = listTasksResponseSchema;
export type ReorderTasksResponse = z.infer<typeof reorderTasksResponseSchema>;
