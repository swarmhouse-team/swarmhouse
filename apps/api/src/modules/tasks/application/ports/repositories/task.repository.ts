import type { Task, ListTasksQuery, ListTasksResponse } from '@robots/shared';

export type NewTask = Omit<Task, 'createdAt'> & { idempotencyKey: string };

export abstract class TaskRepository {
  abstract findByKey(warehouseId: string, createdBy: string, key: string): Promise<Task | null>;
  abstract insertIfAbsent(input: NewTask): Promise<Task | null>;
  abstract delete(warehouseId: string, taskId: string): Promise<boolean>;
  abstract list(warehouseId: string, page: ListTasksQuery): Promise<ListTasksResponse>;
}
