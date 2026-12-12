import type { SimulationState } from '../core';
import type { OrchestratorConfig, OrchestratorResult } from './types';

import { assignTasks } from './assignment';
import { planTaskRoutes } from './planning';
import { planHomeRoutes } from './parking';
import { cancelUnsafeRoutes } from './safety';

export function orchestrate(
  state: SimulationState,
  config: OrchestratorConfig,
): OrchestratorResult {
  let result: OrchestratorResult = {
    state,
    events: [],
    errors: [],
  };

  result = cancelUnsafeRoutes(result);
  result = assignTasks(result, config);
  result = planTaskRoutes(result, config);
  result = planHomeRoutes(result, config);
  result = cancelUnsafeRoutes(result);

  return result;
}
