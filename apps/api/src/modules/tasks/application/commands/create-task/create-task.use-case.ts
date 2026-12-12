import type { TaskNotifier } from '../../ports/system/task-notifier';
import { Task } from '../../../domain/entities/task';
import { SameRouteStationsError } from '../../../domain/errors/route.errors';
import { TaskRoute } from '../../../domain/vo/task-route';
import type { QueryBus } from '@nestjs/cqrs';
import type { CreateTaskRequest, Task as TaskResponse } from '@robots/shared';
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
      const route = this.createRoute(input);
      const { fromStationId, toStationId } = route;
      const replay = (task: TaskResponse) => {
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
        const plannedTask = Task.create({
          id: this.ids.next(),
          warehouseId,
          route,
          fromStationName: from.name,
          toStationName: to.name,
          createdBy: actorUserId,
          idempotencyKey,
        });
        const task = await this.tasks.insertIfAbsent(plannedTask);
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

  private createRoute(input: CreateTaskRequest): TaskRoute {
    try {
      return TaskRoute.create(input.fromStationId, input.toStationId);
    } catch (error) {
      if (error instanceof SameRouteStationsError) throw new SameStationsError();
      throw error;
    }
  }
}
