import {
  API_ERROR_CODES,
  createTaskResponseSchema,
  reorderTasksRequestSchema,
  reorderTasksResponseSchema,
  listTasksResponseSchema,
  type Task,
} from '@robots/shared';
import { http, HttpError } from '@/shared/api';
import type { changes, SavedTask } from '../model/editor';

const path = (roomId: string) => '/warehouses/' + encodeURIComponent(roomId) + '/tasks';

export async function listTasks(roomId: string, signal: AbortSignal) {
  const items: Task[] = [];
  let total: number;
  do {
    const page = await http(path(roomId) + '?limit=100&offset=' + items.length, {
      signal,
      schema: listTasksResponseSchema,
    });
    items.push(...page.items);
    total = page.total;
    if (!page.items.length) break;
  } while (items.length < total);
  return [...new Map(items.map((t) => [t.id, t])).values()];
}

// Each request commits independently. Record its result before attempting the next one.
export async function saveTasks(
  roomId: string,
  saved: SavedTask[],
  delta: ReturnType<typeof changes>,
  checkpoint: (tasks: SavedTask[]) => void,
) {
  let current = saved;
  for (const { key, fromStationId, toStationId } of delta.add) {
    const task = await http(path(roomId), {
      method: 'POST',
      body: { fromStationId, toStationId, idempotencyKey: key },
      schema: createTaskResponseSchema,
    });
    current = [...current, { key, id: task.id }];
    checkpoint(current);
  }
  for (const { id } of delta.remove) {
    try {
      await http<void>(path(roomId) + '/' + encodeURIComponent(id), { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof HttpError && error.code === API_ERROR_CODES.TASK_NOT_FOUND))
        throw error;
    }
    current = current.filter((t) => t.id !== id);
    checkpoint(current);
  }
  // GET loads every page, so omit offset to check membership of the entire queue.
  const byKey = new Map(current.map((task) => [task.key, task]));
  const ordered = delta.order.flatMap((key) => byKey.get(key) ?? []);
  if (ordered.every((task, index) => task.id === current[index]?.id)) return;
  const body = reorderTasksRequestSchema.parse({ taskIds: ordered.map((task) => task.id) });
  const result = await http(path(roomId) + '/order', {
    method: 'PUT',
    body,
    schema: reorderTasksResponseSchema,
  });
  if (
    result.total !== ordered.length ||
    result.items.length !== ordered.length ||
    result.items.some((task, index) => task.id !== ordered[index]?.id)
  ) {
    throw new Error('Unexpected task order response');
  }
  checkpoint(ordered);
}
