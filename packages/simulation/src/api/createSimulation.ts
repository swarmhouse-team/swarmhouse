import type { RobotState } from '../contracts';
import type { SimulationState } from '../core';

import type { SimulationInitConfig, CreateSimulationResult, SimulationInitError } from './types';

import {
  validateConfig,
  validateGridConfig,
  validateGrid,
  validateRobotConfigs,
} from './validation';

import { prepareGrid } from './prepare-grid';

export function createSimulation(initConfig: SimulationInitConfig): CreateSimulationResult {
  const { config, robotConfigs } = initConfig;

  const configErrors = validateConfig(config);

  const gridConfigErrors = validateGridConfig(initConfig.grid);

  if (gridConfigErrors.length > 0) {
    return {
      success: false,
      errors: [...configErrors, ...gridConfigErrors],
    };
  }

  const grid = prepareGrid(initConfig.grid);

  const gridErrors = validateGrid(grid);

  const errors: SimulationInitError[] = [...configErrors, ...gridErrors];

  if (gridErrors.length === 0) {
    errors.push(...validateRobotConfigs(robotConfigs, grid));
  }

  if (errors.length > 0) {
    return {
      success: false,
      errors,
    };
  }

  const robots: RobotState[] = robotConfigs.map((robotConfig) => ({
    id: robotConfig.id,
    position: { ...robotConfig.initialPosition },
    direction: robotConfig.initialDirection,
    status: 'idle',
  }));

  const state: SimulationState = {
    tick: 0,

    config: { ...config },

    grid,

    robotConfigs: robotConfigs.map((robotConfig) => ({
      ...robotConfig,
      initialPosition: { ...robotConfig.initialPosition },
      homePosition: { ...robotConfig.homePosition },
    })),

    robots,

    routes: [],

    tasks: [],
  };

  return {
    success: true,
    state,
  };
}
