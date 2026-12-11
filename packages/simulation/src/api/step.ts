import { tick } from '../core';
import type { SimulationState } from '../core';

import { orchestrate } from '../orchestrator';

import type { StepResult } from './types';

export function step(state: SimulationState): StepResult {
  const orchestratorResult = orchestrate(state, {
    maxSearchTicks: state.config.maxSearchTicks,
  });

  if (orchestratorResult.errors.length > 0) {
    return {
      success: false,
      source: 'ORCHESTRATOR',
      errors: orchestratorResult.errors,
    };
  }

  const tickResult = tick(orchestratorResult.state);

  if (!tickResult.success) {
    return {
      success: false,
      source: 'CORE',
      error: tickResult.error,
    };
  }

  return {
    success: true,
    state: tickResult.state,
    events: [...orchestratorResult.events, ...tickResult.events],
  };
}
