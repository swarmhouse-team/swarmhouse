import { ApplicationError } from '../../../../common/application/application.error';
import { API_ERROR_CODES } from '@robots/shared';

export class StationNotFoundError extends ApplicationError {
  constructor() {
    super(API_ERROR_CODES.STATION_NOT_FOUND, 'Station not found', undefined, undefined, {
      clientStatus: 404,
    });
  }
}
export class TaskNotFoundError extends ApplicationError {
  constructor() {
    super(API_ERROR_CODES.TASK_NOT_FOUND, 'Task not found', undefined, undefined, {
      clientStatus: 404,
    });
  }
}
export class IdempotencyConflictError extends ApplicationError {
  constructor() {
    super(
      API_ERROR_CODES.IDEMPOTENCY_KEY_CONFLICT,
      'Key already used for a different route',
      undefined,
      undefined,
      { clientStatus: 409 },
    );
  }
}
export class SameStationsError extends ApplicationError {
  constructor() {
    super(API_ERROR_CODES.TASK_SAME_STATIONS, 'Stations must differ', undefined, undefined, {
      clientStatus: 400,
    });
  }
}

export class TaskCreationRetryLimitError extends ApplicationError {
  constructor() {
    super(
      API_ERROR_CODES.SERVICE_UNAVAILABLE,
      'Could not create the task after concurrent changes. Retry with the same idempotency key.',
      undefined,
      undefined,
      { clientStatus: 503 },
    );
  }
}

export class TaskOrderConflictError extends ApplicationError {
  constructor() {
    super(
      API_ERROR_CODES.TASK_ORDER_CONFLICT,
      'Task list changed. Reload the queue.',
      undefined,
      undefined,
      { clientStatus: 409 },
    );
  }
}
