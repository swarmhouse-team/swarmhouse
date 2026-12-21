import type { SimulationConfig, Grid, GridConfig, Position, RobotConfig } from '../contracts';
import type { SimulationInitError } from './types';
import { isInsideGrid, isObstacle } from '../utils';

function isValidGridPosition(position: Position, grid: Grid): boolean {
  return (
    Number.isInteger(position.x) && Number.isInteger(position.y) && isInsideGrid(position, grid)
  );
}
function isValidDirection(direction: unknown): boolean {
  return (
    direction === 'UP' || direction === 'RIGHT' || direction === 'DOWN' || direction === 'LEFT'
  );
}

export function validateConfig(config: SimulationConfig): SimulationInitError[] {
  const errors: SimulationInitError[] = [];

  if (!Number.isInteger(config.cargoHandlingTicks) || config.cargoHandlingTicks <= 0) {
    errors.push({
      code: 'INVALID_CONFIG',
      message: 'cargoHandlingTicks must be a positive integer',
    });
  }

  if (!Number.isInteger(config.maxSearchTicks) || config.maxSearchTicks <= 0) {
    errors.push({
      code: 'INVALID_CONFIG',
      message: 'maxSearchTicks must be a positive integer',
    });
  }

  return errors;
}
export function validateGrid(grid: Grid): SimulationInitError[] {
  const errors: SimulationInitError[] = [];

  if (
    !Number.isInteger(grid.width) ||
    !Number.isInteger(grid.height) ||
    grid.width <= 0 ||
    grid.height <= 0
  ) {
    errors.push({
      code: 'INVALID_GRID',
      message: 'Grid dimensions must be positive integers',
    });

    return errors;
  }

  const obstaclePositions = new Set<string>();

  for (const obstacle of grid.obstacles) {
    if (!isValidGridPosition(obstacle, grid)) {
      errors.push({
        code: 'INVALID_OBSTACLE',
        message: 'Obstacle position is invalid',
        position: obstacle,
      });
    }

    const key = `${obstacle.x},${obstacle.y}`;

    if (obstaclePositions.has(key)) {
      errors.push({
        code: 'DUPLICATE_OBSTACLE',
        message: 'Duplicate obstacle position',
        position: obstacle,
      });
    }

    obstaclePositions.add(key);
  }

  const stationIds = new Set<string>();

  for (const station of grid.stations) {
    if (stationIds.has(station.id)) {
      errors.push({
        code: 'DUPLICATE_STATION_ID',
        message: 'Duplicate station ID',
        stationId: station.id,
      });
    }

    stationIds.add(station.id);

    if (station.serviceCells.length === 0) {
      errors.push({
        code: 'INVALID_SERVICE_CELL',
        message: 'Station must have at least one service cell',
        stationId: station.id,
      });
    }

    for (const position of station.serviceCells) {
      if (!isValidGridPosition(position, grid) || isObstacle(position, grid)) {
        errors.push({
          code: 'INVALID_SERVICE_CELL',
          message: 'Station service cell is invalid',
          stationId: station.id,
          position,
        });
      }
    }
  }

  return errors;
}
export function validateRobotConfigs(
  robotConfigs: readonly RobotConfig[],
  grid: Grid,
): SimulationInitError[] {
  const errors: SimulationInitError[] = [];

  const robotIds = new Set<string>();
  const initialPositions = new Set<string>();
  const homePositions = new Set<string>();

  for (const robot of robotConfigs) {
    if (robotIds.has(robot.id)) {
      errors.push({
        code: 'DUPLICATE_ROBOT_ID',
        message: 'Duplicate robot ID',
        robotId: robot.id,
      });
    }

    robotIds.add(robot.id);

    if (
      !isValidGridPosition(robot.initialPosition, grid) ||
      isObstacle(robot.initialPosition, grid)
    ) {
      errors.push({
        code: 'INVALID_INITIAL_POSITION',
        message: 'Robot initial position is invalid',
        robotId: robot.id,
        position: robot.initialPosition,
      });
    }

    if (!isValidGridPosition(robot.homePosition, grid) || isObstacle(robot.homePosition, grid)) {
      errors.push({
        code: 'INVALID_HOME_POSITION',
        message: 'Robot home position is invalid',
        robotId: robot.id,
        position: robot.homePosition,
      });
    }

    const initialKey = `${robot.initialPosition.x},${robot.initialPosition.y}`;

    if (initialPositions.has(initialKey)) {
      errors.push({
        code: 'DUPLICATE_INITIAL_POSITION',
        message: 'Duplicate robot initial position',
        robotId: robot.id,
        position: robot.initialPosition,
      });
    }

    initialPositions.add(initialKey);

    const homeKey = `${robot.homePosition.x},${robot.homePosition.y}`;

    if (homePositions.has(homeKey)) {
      errors.push({
        code: 'DUPLICATE_HOME_POSITION',
        message: 'Duplicate robot home position',
        robotId: robot.id,
        position: robot.homePosition,
      });
    }
    homePositions.add(homeKey);

    if (!isValidDirection(robot.initialDirection)) {
      errors.push({
        code: 'INVALID_INITIAL_DIRECTION',
        message: 'Robot initial direction is invalid',
        robotId: robot.id,
      });
    }

    if (!isValidDirection(robot.homeDirection)) {
      errors.push({
        code: 'INVALID_HOME_DIRECTION',
        message: 'Robot home direction is invalid',
        robotId: robot.id,
      });
    }
  }

  return errors;
}
export function validateGridConfig(config: GridConfig): SimulationInitError[] {
  const errors: SimulationInitError[] = [];

  if (
    !Number.isInteger(config.width) ||
    !Number.isInteger(config.height) ||
    config.width <= 0 ||
    config.height <= 0
  ) {
    return [
      {
        code: 'INVALID_GRID',
        message: 'Grid dimensions must be positive integers',
      },
    ];
  }

  const obstaclePositions = new Set(
    config.obstacles.map((position) => `${position.x},${position.y}`),
  );

  const stationPositions = new Set<string>();

  for (const station of config.stations) {
    const { position } = station;

    const isValidPosition =
      Number.isInteger(position.x) &&
      Number.isInteger(position.y) &&
      position.x >= 0 &&
      position.x < config.width &&
      position.y >= 0 &&
      position.y < config.height;

    if (!isValidPosition) {
      errors.push({
        code: 'INVALID_STATION_POSITION',
        message: 'Station position is invalid',
        stationId: station.id,
        position,
      });
    }

    const key = `${position.x},${position.y}`;

    if (stationPositions.has(key)) {
      errors.push({
        code: 'DUPLICATE_STATION_POSITION',
        message: 'Duplicate station position',
        stationId: station.id,
        position,
      });
    }

    stationPositions.add(key);

    if (obstaclePositions.has(key)) {
      errors.push({
        code: 'STATION_OBSTACLE_COLLISION',
        message: 'Station overlaps an obstacle',
        stationId: station.id,
        position,
      });
    }
  }

  return errors;
}
