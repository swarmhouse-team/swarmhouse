import { describe, expectTypeOf, it } from 'vitest';

import type { TaskStatus } from '../index';

describe('Task contract', () => {
  it('exposes the supported runtime statuses', () => {
    expectTypeOf<TaskStatus>().toEqualTypeOf<'queued' | 'in_progress' | 'completed' | 'failed'>();
  });
});
