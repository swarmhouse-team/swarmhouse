import type { TaskCreatedEvent, TaskDeletedEvent } from '@robots/shared';

/** Schedule a warehouse room notification inside the current transaction. */
export abstract class TaskNotifier {
  abstract created(task: TaskCreatedEvent): void;
  abstract deleted(event: TaskDeletedEvent): void;
}
