import { describe, expect, it } from 'vitest';
import { apiErrorSchema } from '../api-error';
import { validTasks } from '../fixtures';
import {
  reorderTasksRequestSchema,
  createTaskRequestSchema,
  listTasksQuerySchema,
  taskSchema,
} from './task';
import { removeStationOperationSchema, stationInUseParamsSchema } from './warehouse';
import { taskCreatedEventSchema, taskDeletedEventSchema } from './warehouse-realtime';

const task = validTasks[0]!;
const { fromStationId, toStationId, warehouseId, id } = task;
const route = { fromStationId, toStationId };
describe('task contracts', () => {
  it('validates task order and normalizes UUIDs before checking duplicates', () => {
    const upper = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    expect(reorderTasksRequestSchema.parse({ taskIds: [upper, id] }).taskIds).toEqual([
      upper.toLowerCase(),
      id,
    ]);
    expect(
      reorderTasksRequestSchema.safeParse({ taskIds: [upper, upper.toLowerCase()] }).success,
    ).toBe(false);
    expect(reorderTasksRequestSchema.safeParse({ taskIds: ['bad'] }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, position: -1 }).success).toBe(false);
  });
  it('distinguishes a complete queue from an explicit page', () => {
    expect(reorderTasksRequestSchema.parse({ taskIds: [id], offset: 0 }).offset).toBe(0);
    expect(reorderTasksRequestSchema.safeParse({ taskIds: [id], offset: -1 }).success).toBe(false);
    expect(reorderTasksRequestSchema.safeParse({ taskIds: [], offset: 0 }).success).toBe(false);
    const taskIds = Array.from(
      { length: 101 },
      (_, n) => '11111111-1111-4111-8111-' + String(n).padStart(12, '0'),
    );
    expect(reorderTasksRequestSchema.safeParse({ taskIds, offset: 0 }).success).toBe(false);
    expect(reorderTasksRequestSchema.safeParse({ taskIds }).success).toBe(true);
  });
  it('accepts planned tasks and both event payloads', () => {
    expect(taskCreatedEventSchema.parse(task)).toEqual(task);
    expect(taskDeletedEventSchema.parse({ warehouseId, taskId: id })).toEqual({
      warehouseId,
      taskId: id,
    });
    expect(taskDeletedEventSchema.safeParse({ warehouseId, taskId: 'bad' }).success).toBe(false);
  });
  it('rejects invalid UUIDs and identical stations', () => {
    expect(taskSchema.safeParse({ ...task, id: 'bad' }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, toStationId: fromStationId }).success).toBe(false);
    expect(
      createTaskRequestSchema.safeParse({
        ...route,
        toStationId: fromStationId,
        idempotencyKey: 'key',
      }).success,
    ).toBe(false);
  });
  it.each([undefined, '', '   ', 'a'.repeat(129)])('rejects invalid key %s', (idempotencyKey) => {
    expect(createTaskRequestSchema.safeParse({ ...route, idempotencyKey }).success).toBe(false);
  });
  it('accepts a 128 character key', () => {
    expect(
      createTaskRequestSchema.safeParse({ ...route, idempotencyKey: 'a'.repeat(128) }).success,
    ).toBe(true);
  });
  it('defaults and converts pagination', () => {
    expect(listTasksQuerySchema.parse({})).toEqual({ limit: 20, offset: 0 });
    expect(listTasksQuerySchema.parse({ limit: '100', offset: '2' })).toEqual({
      limit: 100,
      offset: 2,
    });
  });
  it.each([
    { limit: '0' },
    { limit: '101' },
    { offset: '-1' },
    { offset: '0.5' },
    { limit: 'abc' },
  ])('rejects invalid pagination %o', (query) => {
    expect(listTasksQuerySchema.safeParse(query).success).toBe(false);
  });
});
describe('station confirmation', () => {
  const op = { type: 'removeStation', stationId: fromStationId };
  const params = { stationId: fromStationId, count: 3, confirmationToken: 'token' };
  it('accepts initial and confirmed requests', () => {
    expect(removeStationOperationSchema.parse(op)).toEqual(op);
    expect(
      removeStationOperationSchema.safeParse({ ...op, confirm: true, confirmationToken: 'token' })
        .success,
    ).toBe(true);
    expect(removeStationOperationSchema.safeParse({ ...op, confirm: true }).success).toBe(false);
    expect(
      removeStationOperationSchema.safeParse({ ...op, confirmationToken: 'token' }).success,
    ).toBe(false);
  });
  it('preserves params in the details array', () => {
    const error = {
      code: 'STATION_IN_USE',
      message: 'Station in use',
      details: [
        { path: 'operation.stationId', code: 'STATION_IN_USE', message: 'Station in use', params },
      ],
    };
    expect(apiErrorSchema.parse(error)).toEqual(error);
    expect(stationInUseParamsSchema.parse(params)).toEqual(params);
    expect(stationInUseParamsSchema.safeParse({ ...params, count: 0 }).success).toBe(false);
  });
});
