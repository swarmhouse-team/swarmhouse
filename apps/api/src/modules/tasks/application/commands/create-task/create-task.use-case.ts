import type { TaskNotifier } from '../../ports/system/task-notifier';
import { TaskRoute } from '../../../domain/task-route';
import type { QueryBus } from '@nestjs/cqrs';
import type { CreateTaskRequest, Task } from '@robots/shared';
import type { Transaction } from '../../../../../common/application/transaction';
import type { IdGenerator } from '../../../../../common/application/id-generator';
import { GetStationsForTaskQuery, type WarehouseAccess } from '../../../../warehouse/public';
import type { TaskRepository } from '../../ports/repositories/task.repository';
import {
  IdempotencyConflictError,
  SameStationsError,
  StationNotFoundError,
  TaskCreationRetryLimitError,
} from '../../errors/task.errors';

const MAX_INSERT_ATTEMPTS = 3;

type Input = CreateTaskRequest & { warehouseId: string; actorUserId: string };

export class CreateTask {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly tx: Transaction,
    private readonly tasks: TaskRepository,
    private readonly queries: QueryBus,
    private readonly ids: IdGenerator,
    private readonly notifier: TaskNotifier,
  ) {}
  execute(input: Input) {
    return this.tx.run(async () => {
      const { warehouseId, actorUserId, idempotencyKey } = input;
      await this.access.requireOwner(warehouseId, actorUserId);
      const route = TaskRoute.between(input.fromStationId, input.toStationId);
      if (!route) throw new SameStationsError();
      const { fromStationId, toStationId } = route;
      const replay = (task: Task) => {
        if (!route.matches(task)) throw new IdempotencyConflictError();
        return { created: false, task };
      };
      const existing = await this.tasks.findByKey(warehouseId, actorUserId, idempotencyKey);
      if (existing) return replay(existing);
      const stations = await this.queries.execute(
        new GetStationsForTaskQuery(warehouseId, actorUserId, [fromStationId, toStationId]),
      );
      const from = stations.find((s) => s.id === fromStationId);
      const to = stations.find((s) => s.id === toStationId);
      if (!from || !to) throw new StationNotFoundError();
      // A competing insert can win and then be deleted before our next READ COMMITTED statement.
      for (let attempt = 0; attempt < MAX_INSERT_ATTEMPTS; attempt++) {
        const task = await this.tasks.insertIfAbsent({
          id: this.ids.next(),
          warehouseId,
          fromStationId,
          toStationId,
          fromStationName: from.name,
          toStationName: to.name,
          createdBy: actorUserId,
          idempotencyKey,
        });
        if (task) {
          this.notifier.created(task);
          return { created: true, task };
        }
        const winner = await this.tasks.findByKey(warehouseId, actorUserId, idempotencyKey);
        if (winner) return replay(winner);
      }
      throw new TaskCreationRetryLimitError();
    });
  }
}
