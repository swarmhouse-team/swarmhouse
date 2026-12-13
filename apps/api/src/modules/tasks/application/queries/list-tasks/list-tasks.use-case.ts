import type { ListTasksQuery } from '@robots/shared';
import type { WarehouseAccess } from '../../../../warehouse/public';
import type { TaskRepository } from '../../ports/repositories/task.repository';

export class ListTasks {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly tasks: TaskRepository,
  ) {}
  async execute({
    warehouseId,
    actorUserId,
    limit,
    offset,
  }: ListTasksQuery & { warehouseId: string; actorUserId: string }) {
    await this.access.requireMember(warehouseId, actorUserId);
    return this.tasks.list(warehouseId, { limit, offset });
  }
}
