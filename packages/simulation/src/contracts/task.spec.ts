import { describe, expectTypeOf, it } from 'vitest';

import type { TaskStatus, TaskFailureReason } from '../index';

describe('Task contract', () => {
  it('exposes the supported runtime statuses', () => {
    expectTypeOf<TaskStatus>().toEqualTypeOf<'queued' | 'in_progress' | 'completed' | 'failed'>();
  });

  it('exposes the supported task failure reasons', () => {
    expectTypeOf<TaskFailureReason>().toEqualTypeOf<'NO_PATH' | 'NO_ROBOT_IN_COMPONENT'>();
  });
});
