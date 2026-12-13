import { describe, expect, it } from 'vitest';

import { TaskRoute } from '../vo/task-route';
import { Task } from './task';

describe('Task', () => {
  it('keeps an immutable snapshot of the planned delivery', () => {
    const input = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      warehouseId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      route: TaskRoute.create(
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      ),
      fromStationName: 'Receiving',
      toStationName: 'Shipping',
      createdBy: 'owner',
      idempotencyKey: 'delivery-1',
    };

    const task = Task.create(input);
    expect(task).toMatchObject(input);
    expect(Object.isFrozen(task)).toBe(true);

    input.fromStationName = 'Renamed station';
    expect(task.fromStationName).toBe('Receiving');
  });
});
