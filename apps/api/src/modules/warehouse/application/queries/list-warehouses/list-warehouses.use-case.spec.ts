import { expect, it } from 'vitest';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import { stubWarehouses } from '../../testing/stub-warehouse-repositories';
import { ListWarehouses } from './list-warehouses.use-case';

it('queries membership for each caller, including after an empty result', async () => {
  const query = new ListWarehouses(
    stubWarehouses({
      async listForUser(userId) {
        return userId === 'owner'
          ? [
              {
                id: '11111111-1111-4111-8111-11111111111a',
                name: 'Dock',
                createdAt: null,
                updatedAt: null,
                role: WarehouseRole.OWNER,
              },
            ]
          : [];
      },
    }),
  );
  for (const [actorUserId, total] of [
    ['visitor', 0],
    ['owner', 1],
    ['visitor', 0],
  ] as const) {
    const result = await query.execute({ actorUserId });
    expect(result.total).toBe(total);
    expect(result.items.map(({ myRole }) => myRole)).toEqual(total ? ['owner'] : []);
  }
});
