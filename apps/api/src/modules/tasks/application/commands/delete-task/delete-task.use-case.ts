import type { TaskNotifier } from '../../ports/system/task-notifier';
import type { Transaction } from '../../../../../common/application/transaction';
import type { WarehouseAccess } from '../../../../warehouse/public';
import type { TaskRepository } from '../../ports/repositories/task.repository';
import { TaskNotFoundError } from '../../errors/task.errors';

export class DeleteTask {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly tx: Transaction,
    private readonly tasks: TaskRepository,
    private readonly notifier: TaskNotifier,
  ) {}
  execute({
    warehouseId,
    actorUserId,
    taskId,
  }: {
    warehouseId: string;
    actorUserId: string;
    taskId: string;
  }) {
    return this.tx.run(async () => {
      await this.access.requireOwner(warehouseId, actorUserId);
      if (!(await this.tasks.delete(warehouseId, taskId))) throw new TaskNotFoundError();
      this.notifier.deleted({ warehouseId, taskId });
    });
  }
}
