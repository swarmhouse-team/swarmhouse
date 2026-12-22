import { it, expect, vi } from 'vitest';
import { validTasks } from '@robots/shared';
import { FakeTransaction } from '../../../../../common/testing/fake-transaction';
import { createRecordingLogger } from '../../../../../common/testing/create-recording-logger';
import { ReorderTasks } from './reorder-tasks.use-case';

const task = validTasks[0]!;
const input = { warehouseId: task.warehouseId, actorUserId: 'owner', taskIds: [task.id] };
function setup() {
  const requireOwner = vi.fn().mockResolvedValue(undefined);
  const reorder = vi.fn().mockResolvedValue({ items: [task], total: 1, changed: true });
  const reordered = vi.fn();
  const tx = new FakeTransaction(createRecordingLogger().logger);
  const command = new ReorderTasks({ requireOwner }, tx, { reorder }, { reordered });
  return { requireOwner, reorder, reordered, command };
}
it('checks ownership before touching the queue', async () => {
  const { requireOwner, reorder, command } = setup();
  requireOwner.mockRejectedValue(new Error('forbidden'));
  await expect(command.execute(input)).rejects.toThrow('forbidden');
  expect(requireOwner).toHaveBeenCalledWith(input.warehouseId, input.actorUserId);
  expect(reorder).not.toHaveBeenCalled();
});
it('reports stale membership without publishing', async () => {
  const { reorder, reordered, command } = setup();
  reorder.mockResolvedValue(null);
  await expect(command.execute(input)).rejects.toMatchObject({
    clientStatus: 409,
    code: 'TASK_ORDER_CONFLICT',
  });
  expect(reordered).not.toHaveBeenCalled();
});
it('returns the ordered list and schedules a single event', async () => {
  const { reordered, command } = setup();
  expect(await command.execute(input)).toEqual({ items: [task], total: 1 });
  expect(reordered).toHaveBeenCalledWith({
    warehouseId: input.warehouseId,
    taskIds: input.taskIds,
    positions: [0],
  });
});
