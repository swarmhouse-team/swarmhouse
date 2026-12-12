import type { SimulationState, SimulationEvent, SimulationCommand, CommandError } from '../core';

export type OrchestratorConfig = {
  maxSearchTicks: number;
};

export type OrchestratorError = {
  command: SimulationCommand;
  error: CommandError;
};

export type OrchestratorResult = {
  state: SimulationState;
  events: readonly SimulationEvent[];
  errors: readonly OrchestratorError[];
};
