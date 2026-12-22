import type { ReorderTasksRequest, ReorderTasksResponse } from '@robots/shared';
import type { Transaction } from '../../../../../common/application/transaction';
import type { WarehouseAccess } from '../../../../warehouse/public';
import type { TaskRepository } from '../../ports/repositories/task.repository';
import type { TaskNotifier } from '../../ports/system/task-notifier';
import { TaskOrderConflictError } from '../../errors/task.errors';

export class ReorderTasks {
  constructor(
    private readonly access: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly tx: Transaction,
    private readonly tasks: Pick<TaskRepository, 'reorder'>,
    private readonly notifier: Pick<TaskNotifier, 'reordered'>,
  ) {}
  execute({
    warehouseId,
    actorUserId,
    taskIds,
    offset,
  }: ReorderTasksRequest & {
    warehouseId: string;
    actorUserId: string;
  }): Promise<ReorderTasksResponse> {
    return this.tx.run(async () => {
      await this.access.requireOwner(warehouseId, actorUserId);
      const result = await this.tasks.reorder(warehouseId, taskIds, offset);
      if (!result) throw new TaskOrderConflictError();
      if (result.changed)
        this.notifier.reordered({
          warehouseId,
          taskIds,
          ...(offset === undefined ? {} : { offset }),
          positions: result.items.map((t) => t.position),
        });
      return { items: result.items, total: result.total };
    });
  }
}
