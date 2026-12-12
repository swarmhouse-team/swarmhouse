import type { TaskStatus } from '@robots/shared';

export type { TaskStatus };

export type TaskPhase = 'TO_PICKUP' | 'LOADING' | 'TO_DELIVERY' | 'UNLOADING';

export type TaskFailureReason = 'NO_PATH';

export type Task = {
  id: string;

  pickupStationId: string;
  deliveryStationId: string;
} & (
  | {
      status: 'queued';
      robotId?: never;
      phase?: never;
      remainingHandlingTicks?: never;
      failureReason?: never;
    }
  | {
      status: 'in_progress';
      robotId: string;
      phase: 'TO_PICKUP' | 'TO_DELIVERY';
      remainingHandlingTicks?: never;
      failureReason?: never;
    }
  | {
      status: 'in_progress';
      robotId: string;
      phase: 'LOADING' | 'UNLOADING';
      remainingHandlingTicks: number;
      failureReason?: never;
    }
  | {
      status: 'completed';
      robotId: string;
      phase?: never;
      remainingHandlingTicks?: never;
      failureReason?: never;
    }
  | {
      status: 'failed';
      robotId?: never;
      phase?: never;
      remainingHandlingTicks?: never;
      failureReason: TaskFailureReason;
    }
  | {
      status: 'failed';
      robotId: string;
      phase: 'TO_PICKUP' | 'TO_DELIVERY';
      remainingHandlingTicks?: never;
      failureReason: TaskFailureReason;
    }
);
