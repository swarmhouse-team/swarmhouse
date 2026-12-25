export const ROBOT_ENGINE_VERSION = '0.1.0';

// Simulation API
export { createSimulation, dispatch, step } from './api';

// Connectivity API
export { createGrid } from './api';

export { getComponentId, areStationsConnected, getCommonStationComponentIds } from './connectivity';

export type {
  SimulationInitConfig,
  SimulationInitErrorCode,
  SimulationInitError,
  CreateSimulationResult,
  CreateGridResult,
  ApiCommand,
  DispatchResult,
  StepResult,
} from './api';

// Domain contracts
export type {
  Position,
  GridConfig,
  Grid,
  ConnectivityIndex,
  Station,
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
