import type { TaskRoute } from '../vo/task-route';

interface CreateTaskInput {
  readonly id: string;
  readonly warehouseId: string;
  readonly route: TaskRoute;
  readonly fromStationName: string;
  readonly toStationName: string;
  readonly createdBy: string;
  readonly idempotencyKey: string;
}

/** A planned delivery with a snapshot of the station names at creation. */
export class Task {
  readonly id: string;
  readonly warehouseId: string;
  readonly route: TaskRoute;
  readonly fromStationName: string;
  readonly toStationName: string;
  readonly createdBy: string;
  readonly idempotencyKey: string;

  private constructor(input: CreateTaskInput) {
    this.id = input.id;
    this.warehouseId = input.warehouseId;
    this.route = input.route;
    this.fromStationName = input.fromStationName;
    this.toStationName = input.toStationName;
    this.createdBy = input.createdBy;
    this.idempotencyKey = input.idempotencyKey;
    Object.freeze(this);
  }

  static create(input: CreateTaskInput): Task {
    return new Task(input);
  }
}
