import type { GridConfig, RobotConfig, SimulationConfig, Position, Grid } from '../contracts';

import type { SimulationState, SimulationEvent, SimulationError, CommandError } from '../core';

import type { OrchestratorError } from '../orchestrator';

export type SimulationInitConfig = {
  grid: GridConfig;
  robotConfigs: readonly RobotConfig[];
  config: SimulationConfig;
};

export type SimulationInitErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_GRID'
  | 'INVALID_OBSTACLE'
  | 'DUPLICATE_OBSTACLE'
  | 'DUPLICATE_STATION_ID'
  | 'INVALID_SERVICE_CELL'
  | 'DUPLICATE_ROBOT_ID'
  | 'INVALID_INITIAL_POSITION'
  | 'INVALID_HOME_POSITION'
  | 'DUPLICATE_INITIAL_POSITION'
  | 'DUPLICATE_HOME_POSITION'
  | 'INVALID_INITIAL_DIRECTION'
  | 'INVALID_HOME_DIRECTION';

export type SimulationInitError = {
  code: SimulationInitErrorCode;
  message: string;
  robotId?: string;
  stationId?: string;
  position?: Position;
};

export type CreateGridResult =
  | {
      success: true;
      grid: Grid;
    }
  | {
      success: false;
      errors: readonly SimulationInitError[];
    };

export type CreateSimulationResult =
  | {
      success: true;
      state: SimulationState;
    }
  | {
      success: false;
      errors: readonly SimulationInitError[];
    };

export type ApiCommand =
  | {
      type: 'CREATE_TASK';
      task: {
        id: string;
        pickupStationId: string;
        deliveryStationId: string;
      };
    }
  | {
      type: 'FAULT_ROBOT';
      robotId: string;
    }
  | {
      type: 'RESTORE_ROBOT';
      robotId: string;
    };

export type DispatchResult =
  | {
      success: true;
      state: SimulationState;
      events: readonly SimulationEvent[];
    }
  | {
      success: false;
      source: 'CORE';
      error: CommandError;
    }
  | {
      success: false;
      source: 'ORCHESTRATOR';
      errors: readonly OrchestratorError[];
    };

export type StepResult =
  | {
      success: true;
      state: SimulationState;
      events: readonly SimulationEvent[];
    }
  | {
      success: false;
      source: 'ORCHESTRATOR';
      errors: readonly OrchestratorError[];
    }
  | {
      success: false;
      source: 'CORE';
      error: SimulationError;
    };
