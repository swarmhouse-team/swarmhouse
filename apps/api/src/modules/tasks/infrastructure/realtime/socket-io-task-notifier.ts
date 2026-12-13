import { Injectable } from '@nestjs/common';
import {
  WAREHOUSE_REALTIME_EVENTS as events,
  type TaskCreatedEvent,
  type TaskDeletedEvent,
} from '@robots/shared';
import { Transaction } from '../../../../common/application/transaction';
import { WarehouseRoomPublisher } from '../../../warehouse-realtime/warehouse-room.publisher';
import type { TaskNotifier } from '../../application/ports/system/task-notifier';

@Injectable()
export class SocketIoTaskNotifier implements TaskNotifier {
  constructor(
    private readonly tx: Transaction,
    private readonly publisher: WarehouseRoomPublisher,
  ) {}
  created(task: TaskCreatedEvent) {
    const payload = { ...task };
    this.tx.afterCommit('tasks.realtime.publish_failed', () =>
      this.publisher.publish(payload.warehouseId, events.taskCreated, payload),
    );
  }
  deleted({ warehouseId, taskId }: TaskDeletedEvent) {
    const payload = { warehouseId: warehouseId.toLowerCase(), taskId: taskId.toLowerCase() };
    this.tx.afterCommit('tasks.realtime.publish_failed', () =>
      this.publisher.publish(payload.warehouseId, events.taskDeleted, payload),
    );
  }
}
