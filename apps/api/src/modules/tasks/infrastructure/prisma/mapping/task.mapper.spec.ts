import { describe, expect, it } from 'vitest';

import { Task } from '../../../domain/entities/task';
import { TaskRoute } from '../../../domain/vo/task-route';
import { toTaskResponse, toTaskRow } from './task.mapper';

const fromStationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const toStationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const fields = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  warehouseId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  fromStationName: 'Receiving',
  toStationName: 'Shipping',
  createdBy: 'owner',
};
const row = { position: 0, ...fields, fromStationId, toStationId, idempotencyKey: 'key' };

describe('task mapper', () => {
  it('flattens the domain route for insertion', () => {
    const task = Task.create({
      ...fields,
      route: TaskRoute.create(fromStationId, toStationId),
      idempotencyKey: 'key',
    });

    expect(toTaskRow(task, 0)).toEqual(row);
  });

  it('serializes the timestamp and keeps the idempotency key private', () => {
    const createdAt = new Date('2026-12-12T10:00:00Z');
    const stored = { ...row, createdAt };

    expect(toTaskResponse(stored)).toEqual({
      ...fields,
      position: 0,
      fromStationId,
      toStationId,
      createdAt: createdAt.toISOString(),
    });
  });
});
