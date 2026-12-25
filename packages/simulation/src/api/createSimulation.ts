import type { RobotState } from '../contracts';
import type { SimulationState } from '../core';

import type { SimulationInitConfig, CreateSimulationResult, SimulationInitError } from './types';

import { buildGrid } from '../connectivity';
import { validateConfig, validateGrid, validateRobotConfigs } from './validation';

export function createSimulation(initConfig: SimulationInitConfig): CreateSimulationResult {
  const { config, grid, robotConfigs } = initConfig;

  const configErrors = validateConfig(config);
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
    grid: buildGrid(grid),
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
