import type { Task, ListTasksQuery, ListTasksResponse } from '@robots/shared';
import type { Task as PlannedTask } from '../../../domain/entities/task';

export abstract class TaskRepository {
  abstract findByKey(warehouseId: string, createdBy: string, key: string): Promise<Task | null>;
  abstract insertIfAbsent(task: PlannedTask): Promise<Task | null>;
  abstract delete(warehouseId: string, taskId: string): Promise<boolean>;
  abstract reorder(
    warehouseId: string,
    taskIds: string[],
    offset?: number,
  ): Promise<({ changed: boolean } & ListTasksResponse) | null>;
  abstract list(warehouseId: string, page: ListTasksQuery): Promise<ListTasksResponse>;
}
