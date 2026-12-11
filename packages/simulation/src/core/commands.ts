import type { Task, RobotState } from '../contracts';

import type { SimulationState, SimulationCommand, CommandResult, SimulationEvent } from './types';

import {
  validateRouteActions,
  isCellOccupiedAtTick,
  isSwapConflict,
  isHandlingCargo,
} from './utils';

export function applyCommand(state: SimulationState, command: SimulationCommand): CommandResult {
  switch (command.type) {
    case 'CREATE_TASK': {
      const taskExists = state.tasks.some((task) => task.id === command.task.id);

      if (taskExists) {
        return {
          success: false,
          error: {
            code: 'TASK_ALREADY_EXISTS',
            taskId: command.task.id,
            message: `Task ${command.task.id} already exists`,
          },
        };
      }
      const pickupStationExists = state.grid.stations.some(
        (station) => station.id === command.task.pickupStationId,
      );

      if (!pickupStationExists) {
        return {
          success: false,
          error: {
            code: 'STATION_NOT_FOUND',
            taskId: command.task.id,
            stationId: command.task.pickupStationId,
            message: 'Pickup station not found',
          },
        };
      }

      const deliveryStationExists = state.grid.stations.some(
        (station) => station.id === command.task.deliveryStationId,
      );

      if (!deliveryStationExists) {
        return {
          success: false,
          error: {
            code: 'STATION_NOT_FOUND',
            taskId: command.task.id,
            stationId: command.task.deliveryStationId,
            message: 'Delivery station not found',
          },
        };
      }

      if (command.task.pickupStationId === command.task.deliveryStationId) {
        return {
          success: false,
          error: {
            code: 'INVALID_TASK_STATIONS',
            taskId: command.task.id,
            stationId: command.task.pickupStationId,
            message: 'Pickup and delivery stations must be different',
          },
        };
      }
      const newTask: Task = {
        id: command.task.id,
        pickupStationId: command.task.pickupStationId,
        deliveryStationId: command.task.deliveryStationId,
        status: 'queued',
      };

      return {
        success: true,
        state: {
          ...state,
          tasks: [...state.tasks, newTask],
        },
        events: [
          {
            type: 'TASK_CREATED',
            taskId: newTask.id,
          },
        ],
      };
    }
    case 'ASSIGN_TASK': {
      const task = state.tasks.find((task) => task.id === command.taskId);

      if (!task) {
        return {
          success: false,
          error: {
            code: 'TASK_NOT_FOUND',
            taskId: command.taskId,
            message: 'Task not found',
          },
        };
      }

      const robot = state.robots.find((robot) => robot.id === command.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.robotId,
            message: 'Robot not found',
          },
        };
      }
      if (task.status !== 'queued') {
        return {
          success: false,
          error: {
            code: 'INVALID_TASK_STATE',
            taskId: task.id,
            message: 'Task must be queued',
          },
        };
      }

      if (robot.status !== 'idle') {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: 'Robot must be idle',
          },
        };
      }
      const hasActiveTask = state.tasks.some(
        (task) => task.robotId === robot.id && task.status === 'in_progress',
      );

      if (hasActiveTask) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: 'Robot already has an active task',
          },
        };
      }
      const nextRoutes = state.routes.filter((route) => route.robotId !== robot.id);
      const nextTasks: Task[] = state.tasks.map((item) =>
        item.id === task.id
          ? {
              id: item.id,
              pickupStationId: item.pickupStationId,
              deliveryStationId: item.deliveryStationId,
              status: 'in_progress',
              phase: 'TO_PICKUP',
              robotId: robot.id,
            }
          : item,
      );

      const nextRobots: RobotState[] = state.robots.map((item) =>
        item.id === robot.id
          ? {
              ...item,
              status: 'busy',
              waitingReason: undefined,
            }
          : item,
      );
      return {
        success: true,
        state: {
          ...state,
          tasks: nextTasks,
          robots: nextRobots,
          routes: nextRoutes,
        },
        events: [
          {
            type: 'TASK_ASSIGNED',
            taskId: task.id,
            robotId: robot.id,
          },
        ],
      };
    }
    case 'FAIL_TASK': {
      const task = state.tasks.find((task) => task.id === command.taskId);

      if (!task) {
        return {
          success: false,
          error: {
            code: 'TASK_NOT_FOUND',
            taskId: command.taskId,
            message: 'Task not found',
          },
        };
      }

      if (task.status === 'queued') {
        const failedTask: Task = {
          ...task,
          status: 'failed',
          failureReason: command.failureReason,
        };

        return {
          success: true,
          state: {
            ...state,
            tasks: state.tasks.map((item) => (item.id === task.id ? failedTask : item)),
          },
          events: [
            {
              type: 'TASK_FAILED',
              taskId: task.id,
              failureReason: command.failureReason,
            },
          ],
        };
      }

      if (
        task.status !== 'in_progress' ||
        (task.phase !== 'TO_PICKUP' && task.phase !== 'TO_DELIVERY')
      ) {
        return {
          success: false,
          error: {
            code: 'INVALID_TASK_STATE',
            taskId: task.id,
            message: 'Task cannot fail in its current state',
          },
        };
      }

      const robot = state.robots.find((robot) => robot.id === task.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: task.robotId,
            taskId: task.id,
            message: 'Assigned robot not found',
          },
        };
      }

      const failedTask: Task = {
        ...task,
        status: 'failed',
        failureReason: command.failureReason,
      };

      const nextRobotStatus: RobotState['status'] =
        task.phase === 'TO_DELIVERY' || robot.status === 'fault' ? 'fault' : 'idle';

      const events: SimulationEvent[] = [
        {
          type: 'TASK_FAILED',
          taskId: task.id,
          robotId: robot.id,
          phase: task.phase,
          failureReason: command.failureReason,
        },
      ];

      if (nextRobotStatus === 'fault' && robot.status !== 'fault') {
        events.push({
          type: 'ROBOT_FAULT',
          robotId: robot.id,
        });
      }

      return {
        success: true,
        state: {
          ...state,
          tasks: state.tasks.map((item) => (item.id === task.id ? failedTask : item)),
          robots: state.robots.map((item) =>
            item.id === robot.id
              ? {
                  ...item,
                  status: nextRobotStatus,
                  waitingReason: undefined,
                }
              : item,
          ),
          routes: state.routes.filter((route) => route.robotId !== robot.id),
        },
        events,
      };
    }
    case 'SET_ROUTE': {
      const robot = state.robots.find((robot) => robot.id === command.route.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.route.robotId,
            message: `Robot ${command.route.robotId} not found`,
          },
        };
      }
      if (robot.status === 'fault') {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: command.route.robotId,
            message: `Cannot set route for robot ${command.route.robotId}: robot is in fault state`,
          },
        };
      }
      if (isHandlingCargo(state, robot.id)) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: `Cannot set route for robot ${robot.id}: robot is handling cargo`,
          },
        };
      }
      if (command.route.startTick !== state.tick) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROUTE',
            robotId: command.route.robotId,
            message: `Route must start at current tick ${state.tick}`,
          },
        };
      }
      if (command.route.steps.length === 0) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROUTE',
            robotId: command.route.robotId,
            message: `Route for robot ${command.route.robotId} cannot be empty`,
          },
        };
      }
      if (command.route.steps[0].tick !== command.route.startTick + 1) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROUTE',
            robotId: command.route.robotId,
            message: `First route step must complete at tick ${command.route.startTick + 1}`,
          },
        };
      }

      if (isCellOccupiedAtTick(state, robot.id, robot.position, state.tick)) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROUTE',
            robotId: robot.id,
            message: `Robot ${robot.id} has a collision at current tick ${state.tick}`,
          },
        };
      }

      const steps = command.route.steps;

      for (let i = 1; i < steps.length; i++) {
        if (steps[i].tick !== steps[i - 1].tick + 1) {
          return {
            success: false,
            error: {
              code: 'INVALID_ROUTE',
              robotId: command.route.robotId,
              message: `Route steps must have consecutive ticks`,
            },
          };
        }
      }

      if (!validateRouteActions(robot, command.route, state.grid)) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROUTE',
            robotId: command.route.robotId,
            message: `Invalid route actions for robot ${command.route.robotId}`,
          },
        };
      }

      let previousPosition = robot.position;

      for (const step of command.route.steps) {
        if (
          isCellOccupiedAtTick(state, robot.id, step.position, step.tick) ||
          isSwapConflict(state, robot.id, previousPosition, step.position, step.tick)
        ) {
          return {
            success: false,
            error: {
              code: 'INVALID_ROUTE',
              robotId: robot.id,
              message: `Route collision for robot ${robot.id} at tick ${step.tick}`,
            },
          };
        }

        previousPosition = step.position;
      }

      const lastStep = command.route.steps[command.route.steps.length - 1];

      const latestRouteTick = Math.max(
        lastStep.tick,
        ...state.routes.flatMap((route) => route.steps.map((step) => step.tick)),
      );

      for (let tick = lastStep.tick + 1; tick <= latestRouteTick; tick++) {
        if (isCellOccupiedAtTick(state, robot.id, lastStep.position, tick)) {
          return {
            success: false,
            error: {
              code: 'INVALID_ROUTE',
              robotId: robot.id,
              message: `Robot ${robot.id} has a collision after route ends at tick ${tick}`,
            },
          };
        }
      }

      const hasActiveTask = state.tasks.some(
        (task) => task.robotId === robot.id && task.status === 'in_progress',
      );

      return {
        success: true,
        state: {
          ...state,
          robots: state.robots.map((item) =>
            item.id === robot.id
              ? {
                  ...item,
                  status: hasActiveTask ? 'busy' : 'idle',
                  waitingReason: undefined,
                }
              : item,
          ),
          routes: [...state.routes.filter((route) => route.robotId !== robot.id), command.route],
        },
        events: [],
      };
    }
    case 'CANCEL_ROUTE': {
      const robot = state.robots.find((robot) => robot.id === command.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.robotId,
            message: `Robot ${command.robotId} not found`,
          },
        };
      }

      const hasRoute = state.routes.some((route) => route.robotId === robot.id);

      if (!hasRoute) {
        return {
          success: true,
          state,
          events: [],
        };
      }

      return {
        success: true,
        state: {
          ...state,
          routes: state.routes.filter((route) => route.robotId !== robot.id),
        },
        events: [
          {
            type: 'ROUTE_CANCELLED',
            robotId: robot.id,
          },
        ],
      };
    }
    case 'SET_ROBOT_WAITING': {
      const robot = state.robots.find((robot) => robot.id === command.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.robotId,
            message: `Robot ${command.robotId} not found`,
          },
        };
      }

      if (robot.status === 'fault') {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: `Robot ${robot.id} is in fault state`,
          },
        };
      }

      if (isHandlingCargo(state, robot.id)) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: `Robot ${robot.id} is handling cargo`,
          },
        };
      }

      return {
        success: true,
        state: {
          ...state,
          robots: state.robots.map((item) =>
            item.id === robot.id
              ? {
                  ...item,
                  status: 'waiting',
                  waitingReason: command.reason,
                }
              : item,
          ),
          routes: state.routes.filter((route) => route.robotId !== robot.id),
        },
        events: [
          {
            type: 'ROBOT_WAITING',
            robotId: robot.id,
            reason: command.reason,
          },
        ],
      };
    }
    case 'RESUME_ROBOT': {
      const robot = state.robots.find((robot) => robot.id === command.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.robotId,
            message: 'Robot not found',
          },
        };
      }

      if (robot.status !== 'waiting') {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: `Robot ${robot.id} is not waiting`,
          },
        };
      }

      const hasActiveTask = state.tasks.some(
        (task) => task.robotId === robot.id && task.status === 'in_progress',
      );

      return {
        success: true,
        state: {
          ...state,
          robots: state.robots.map((item) =>
            item.id === robot.id
              ? {
                  ...item,
                  status: hasActiveTask ? 'busy' : 'idle',
                  waitingReason: undefined,
                }
              : item,
          ),
        },
        events: [
          {
            type: 'ROBOT_RESUMED',
            robotId: robot.id,
          },
        ],
      };
    }
    case 'FAULT_ROBOT': {
      const robot = state.robots.find((robot) => robot.id === command.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.robotId,
            message: `Robot ${command.robotId} not found`,
          },
        };
      }
      if (robot.status === 'fault') {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: command.robotId,
            message: `Robot ${command.robotId} is already in fault state`,
          },
        };
      }
      const taskToRequeue = state.tasks.find(
        (task) =>
          task.status === 'in_progress' &&
          task.robotId === command.robotId &&
          (task.phase === 'TO_PICKUP' || task.phase === 'LOADING'),
      );

      return {
        success: true,
        state: {
          ...state,
          robots: state.robots.map((robot) =>
            robot.id === command.robotId
              ? {
                  ...robot,
                  status: 'fault' as const,
                  waitingReason: undefined,
                }
              : robot,
          ),
          routes: state.routes.filter((route) => route.robotId !== command.robotId),
          tasks: taskToRequeue
            ? [
                ...state.tasks.filter((task) => task.id !== taskToRequeue.id),
                {
                  id: taskToRequeue.id,
                  pickupStationId: taskToRequeue.pickupStationId,
                  deliveryStationId: taskToRequeue.deliveryStationId,
                  status: 'queued' as const,
                },
              ]
            : state.tasks,
        },
        events: [
          {
            type: 'ROBOT_FAULT',
            robotId: command.robotId,
          },
          ...(taskToRequeue
            ? [
                {
                  type: 'TASK_REQUEUED' as const,
                  taskId: taskToRequeue.id,
                  robotId: command.robotId,
                },
              ]
            : []),
        ],
      };
    }
    case 'RESTORE_ROBOT': {
      const robot = state.robots.find((robot) => robot.id === command.robotId);

      if (!robot) {
        return {
          success: false,
          error: {
            code: 'ROBOT_NOT_FOUND',
            robotId: command.robotId,
            message: `Robot ${command.robotId} not found`,
          },
        };
      }
      if (robot.status !== 'fault') {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: command.robotId,
            message: `Robot ${command.robotId} is not in fault state`,
          },
        };
      }
      const hasUndeliveredCargo = state.tasks.some(
        (task) =>
          task.robotId === robot.id && task.status === 'failed' && task.phase === 'TO_DELIVERY',
      );

      if (hasUndeliveredCargo) {
        return {
          success: false,
          error: {
            code: 'INVALID_ROBOT_STATE',
            robotId: robot.id,
            message: `Robot ${robot.id} still carries undelivered cargo`,
          },
        };
      }
      const hasActiveTask = state.tasks.some(
        (task) => task.robotId === robot.id && task.status === 'in_progress',
      );

      const handlingCargo = isHandlingCargo(state, robot.id);

      return {
        success: true,
        state: {
          ...state,
          robots: state.robots.map((robot): RobotState => {
            if (robot.id !== command.robotId) {
              return robot;
            }

            if (handlingCargo) {
              return {
                ...robot,
                status: 'busy',
                waitingReason: undefined,
              };
            }

            if (hasActiveTask) {
              return {
                ...robot,
                status: 'waiting',
                waitingReason: 'WAITING_FOR_PATH',
              };
            }

            return {
              ...robot,
              status: 'idle',
              waitingReason: undefined,
            };
          }),
        },
        events: [
          {
            type: 'ROBOT_RESTORED',
            robotId: command.robotId,
          },
        ],
      };
    }
  }
}
