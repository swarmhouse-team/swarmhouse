import { z } from 'zod';

import type {
  RobotRoute,
  Position,
  Direction,
  Task,
  TaskFailureReason,
  RobotWaitingReason,
} from '../contracts';

import { simulationConfigSchema } from '../contracts/config';
import { gridSchema } from '../contracts/grid';
import { robotConfigSchema, robotStateSchema } from '../contracts/robot';
import { robotRouteSchema } from '../contracts/route';
import { taskSchema } from '../contracts/task';

export const simulationStateSchema = z.strictObject({
  tick: z.int().nonnegative(),
  config: simulationConfigSchema,
  grid: gridSchema,
  robotConfigs: z.array(robotConfigSchema).readonly(),
  robots: z.array(robotStateSchema).readonly(),
  routes: z.array(robotRouteSchema).readonly(),
  tasks: z.array(taskSchema).readonly(),
});

export type SimulationState = z.infer<typeof simulationStateSchema>;

export type SimulationEvent =
  | {
      type: 'ROBOT_MOVED';
      robotId: string;
      position: Position;
      direction: Direction;
    }
  | {
      type: 'ROBOT_TURNED';
      robotId: string;
      direction: Direction;
    }
  | {
      type: 'ROUTE_COMPLETED';
      robotId: string;
    }
  | {
      type: 'TASK_CREATED';
      taskId: string;
    }
  | {
      type: 'TASK_ASSIGNED';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'TASK_REQUEUED';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'ROBOT_FAULT';
      robotId: string;
    }
  | {
      type: 'ROBOT_RESTORED';
      robotId: string;
    }
  | {
      type: 'ROBOT_WAITING';
      robotId: string;
      reason: RobotWaitingReason;
    }
  | {
      type: 'LOADING_STARTED';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'LOADING_COMPLETED';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'UNLOADING_STARTED';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'TASK_COMPLETED';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'TASK_FAILED';
      taskId: string;
      failureReason: TaskFailureReason;
      robotId?: never;
      phase?: never;
    }
  | {
      type: 'TASK_FAILED';
      taskId: string;
      failureReason: TaskFailureReason;
      robotId: string;
      phase: 'TO_PICKUP' | 'TO_DELIVERY';
    }
  | {
      type: 'ROBOT_RESUMED';
      robotId: string;
    }
  | {
      type: 'ROUTE_CANCELLED';
      robotId: string;
    };

export type TickResult =
  | {
      success: true;
      state: SimulationState;
      events: readonly SimulationEvent[];
    }
  | {
      success: false;
      error: SimulationError;
    };

export type SimulationErrorCode =
  'OUT_OF_BOUNDS' | 'OBSTACLE_COLLISION' | 'ROBOT_COLLISION' | 'EDGE_COLLISION' | 'INVALID_ROUTE';

export type SimulationError = {
  code: SimulationErrorCode;
  robotIds: readonly string[];
  tick: number;
  message: string;
};

export type SimulationCommand =
  | {
      type: 'SET_ROUTE';
      route: RobotRoute;
    }
  | {
      type: 'FAULT_ROBOT';
      robotId: string;
    }
  | {
      type: 'RESTORE_ROBOT';
      robotId: string;
    }
  | {
      type: 'SET_ROBOT_WAITING';
      robotId: string;
      reason: RobotWaitingReason;
    }
  | {
      type: 'CREATE_TASK';
      task: Task;
    }
  | {
      type: 'ASSIGN_TASK';
      taskId: string;
      robotId: string;
    }
  | {
      type: 'FAIL_TASK';
      taskId: string;
      failureReason: TaskFailureReason;
    }
  | {
      type: 'RESUME_ROBOT';
      robotId: string;
    }
  | {
      type: 'CANCEL_ROUTE';
      robotId: string;
    };
export type CommandErrorCode =
  | 'ROBOT_NOT_FOUND'
  | 'INVALID_ROUTE'
  | 'INVALID_ROBOT_STATE'
  | 'TASK_ALREADY_EXISTS'
  | 'TASK_NOT_FOUND'
  | 'INVALID_TASK_STATE'
  | 'STATION_NOT_FOUND'
  | 'INVALID_TASK_STATIONS';

export type CommandError = {
  code: CommandErrorCode;
  robotId?: string;
  taskId?: string;
  stationId?: string;
  message: string;
};

export type CommandResult =
  | {
      success: true;
      state: SimulationState;
      events: readonly SimulationEvent[];
    }
  | {
      success: false;
      error: CommandError;
    };
