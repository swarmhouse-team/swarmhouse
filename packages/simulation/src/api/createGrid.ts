import type { GridConfig } from '../contracts';
import type { CreateGridResult } from './types';

import { buildGrid } from '../connectivity';
import { validateGrid } from './validation';

export function createGrid(config: GridConfig): CreateGridResult {
  const errors = validateGrid(config);

  if (errors.length > 0) {
    return {
      success: false,
      errors,
    };
  }

  return {
    success: true,
    grid: buildGrid(config),
  };
}
