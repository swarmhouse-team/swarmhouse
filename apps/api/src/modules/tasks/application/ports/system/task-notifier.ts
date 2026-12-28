import type { TaskReorderedEvent, TaskCreatedEvent, TaskDeletedEvent } from '@robots/shared';

/** Schedule a warehouse room notification inside the current transaction. */
export abstract class TaskNotifier {
  abstract reordered(event: TaskReorderedEvent): void;
  abstract created(task: TaskCreatedEvent): void;
  abstract deleted(event: TaskDeletedEvent): void;
}
