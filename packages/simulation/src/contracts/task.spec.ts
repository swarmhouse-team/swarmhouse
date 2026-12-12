import { describe, expectTypeOf, it } from 'vitest';

import type { TaskStatus } from '@robots/shared';

import type { Task } from './task';

describe('Task contract', () => {
  it('should match shared task statuses', () => {
    expectTypeOf<Task['status']>().toEqualTypeOf<TaskStatus>();
  });
});
