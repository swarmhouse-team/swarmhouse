import { describe, expect, it } from 'vitest';

import { WarehouseMember } from '../../../domain/entities/warehouse-member';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import { WarehouseAccess } from '../../warehouse-access';
import { WarehouseNotFoundError } from '../../errors/application.errors';
import { stubInvitations, stubMembers } from '../../testing/stub-warehouse-repositories';
import { ListWarehouseMembers } from './list-warehouse-members.use-case';

function createAccess(roles: Record<string, WarehouseRole>): WarehouseAccess {
  return new WarehouseAccess(
    stubMembers({
      async find(warehouseId, userId) {
        const role = roles[userId];
        return role ? new WarehouseMember(warehouseId, userId, role) : null;
      },
    }),
  );
}

describe('ListWarehouseMembers', () => {
  it('returns active members and pending invitations for an observer', async () => {
    const members = [
      {
        warehouseId: 'wh-1',
        userId: 'owner',
        name: 'Owner',
        email: 'owner@example.com',
        role: WarehouseRole.OWNER,
      },
      {
        warehouseId: 'wh-1',
        userId: 'observer',
        name: 'Observer',
        email: 'observer@example.com',
        role: WarehouseRole.OBSERVER,
      },
    ];
    const invitations = [
      {
        id: 'inv-1',
        warehouseId: 'wh-1',
        email: 'new@example.com',
        role: WarehouseRole.OBSERVER,
        invitedBy: 'owner',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ];
    const useCase = new ListWarehouseMembers(
      createAccess({ observer: WarehouseRole.OBSERVER }),
      stubMembers({
        async listActive(warehouseId) {
          expect(warehouseId).toBe('wh-1');
          return members;
        },
      }),
      stubInvitations({
        async listForWarehouse(warehouseId) {
          expect(warehouseId).toBe('wh-1');
          return invitations;
        },
      }),
    );

    await expect(
      useCase.execute({ actorUserId: 'observer', warehouseId: 'wh-1' }),
    ).resolves.toEqual({ members, invitations });
  });

  it('rejects a user who is not a member with WarehouseNotFoundError', async () => {
    let listed = false;
    const useCase = new ListWarehouseMembers(
      createAccess({}),
      stubMembers({
        async listActive() {
          listed = true;
          return [];
        },
      }),
      stubInvitations({
        async listForWarehouse() {
          listed = true;
          return [];
        },
      }),
    );

    await expect(
      useCase.execute({ actorUserId: 'stranger', warehouseId: 'wh-1' }),
    ).rejects.toBeInstanceOf(WarehouseNotFoundError);
    expect(listed).toBe(false);
  });
});
