import type { Task } from '@robots/shared';

import type { Prisma, TaskRecord } from '../../../../../generated/prisma/client';
import type { Task as PlannedTask } from '../../../domain/entities/task';

export function toTaskRow(
  { route, ...fields }: PlannedTask,
  position: number,
): Prisma.TaskRecordCreateManyInput {
  return {
    position,
    ...fields,
    fromStationId: route.fromStationId,
    toStationId: route.toStationId,
  };
}

export function toTaskResponse(row: Omit<TaskRecord, 'idempotencyKey'>): Task {
  return {
    id: row.id,
    position: row.position,
    warehouseId: row.warehouseId,
    fromStationId: row.fromStationId,
    toStationId: row.toStationId,
    fromStationName: row.fromStationName,
    toStationName: row.toStationName,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}
