export const ROBOT_ENGINE_VERSION = '0.1.0';

// Public API
export { createSimulation, dispatch, step } from './api';

export { simulationStateSchema } from './core/types';

export type {
  SimulationInitConfig,
  SimulationInitErrorCode,
  SimulationInitError,
  CreateSimulationResult,
  ApiCommand,
  DispatchResult,
  StepResult,
} from './api';

// Domain contracts
export type {
  Position,
  Grid,
  GridConfig,
  Station,
  StationConfig,
  Direction,
  RobotConfig,
  RobotState,
  RobotStatus,
  RobotWaitingReason,
  RobotAction,
  RouteStep,
  RobotRoute,
  Task,
  TaskStatus,
  TaskPhase,
  TaskFailureReason,
  SimulationConfig,
} from './contracts';

// Simulation state, events and errors
export type {
  SimulationState,
  SimulationEvent,
  SimulationError,
  SimulationErrorCode,
  CommandResult,
  CommandError,
  CommandErrorCode,
} from './core';
