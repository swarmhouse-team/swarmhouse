import { describe, expect, it } from 'vitest';

import { FakeTransaction } from '../../../../../common/testing/fake-transaction';
import { createRecordingLogger } from '../../../../../common/testing/create-recording-logger';
import { WarehouseMember } from '../../../domain/entities/warehouse-member';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import {
  CannotModifySelfError,
  LastOwnerError,
  MemberNotFoundError,
  WarehouseForbiddenError,
  WarehouseNotFoundError,
} from '../../errors/application.errors';
import type { StoredWarehouseMember } from '../../ports/repositories/warehouse-member.repository';
import { stubMembers } from '../../testing/stub-warehouse-repositories';
import { WarehouseAccess } from '../../warehouse-access';
import { ChangeWarehouseMemberRole } from './change-warehouse-member-role.use-case';

const OWNER_ID = 'owner';
const OBSERVER_ID = 'observer';

function member(userId: string, role: WarehouseRole): StoredWarehouseMember {
  return { warehouseId: 'wh-1', userId, name: userId, email: `${userId}@example.com`, role };
}

function createUseCase(options: {
  roles?: Record<string, WarehouseRole>;
  members: StoredWarehouseMember[];
  changes: string[];
}): ChangeWarehouseMemberRole {
  const roles = options.roles ?? { [OWNER_ID]: WarehouseRole.OWNER };
  const { logger } = createRecordingLogger();
  const access = new WarehouseAccess(
    stubMembers({
      async find(warehouseId, userId) {
        const role = roles[userId];
        return role ? new WarehouseMember(warehouseId, userId, role) : null;
      },
    }),
  );
  return new ChangeWarehouseMemberRole(
    access,
    new FakeTransaction(logger),
    stubMembers({
      async listActive() {
        return options.members;
      },
      async lockWarehouseForOwnerChange() {
        options.changes.push('lock');
      },
      async countOwners() {
        return options.members.filter((item) => item.role === WarehouseRole.OWNER).length;
      },
      async changeRole(warehouseId, userId, role) {
        options.changes.push(`change:${warehouseId}:${userId}:${role}`);
        return { status: 'done' };
      },
    }),
  );
}

describe('ChangeWarehouseMemberRole', () => {
  it('promotes an observer to owner when the actor is an owner', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({
      members: [member(OWNER_ID, WarehouseRole.OWNER), member(OBSERVER_ID, WarehouseRole.OBSERVER)],
      changes,
    });

    await expect(
      useCase.execute({
        actorUserId: OWNER_ID,
        warehouseId: 'wh-1',
        userId: OBSERVER_ID,
        role: WarehouseRole.OWNER,
      }),
    ).resolves.toMatchObject({ userId: OBSERVER_ID, role: WarehouseRole.OWNER });
    expect(changes).toEqual(['lock', `change:wh-1:${OBSERVER_ID}:OWNER`]);
  });

  it('allows demoting one owner when another owner remains', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({
      members: [member(OWNER_ID, WarehouseRole.OWNER), member('owner-2', WarehouseRole.OWNER)],
      changes,
    });

    await expect(
      useCase.execute({
        actorUserId: OWNER_ID,
        warehouseId: 'wh-1',
        userId: 'owner-2',
        role: WarehouseRole.OBSERVER,
      }),
    ).resolves.toMatchObject({ userId: 'owner-2', role: WarehouseRole.OBSERVER });
    expect(changes).toContain('change:wh-1:owner-2:OBSERVER');
  });

  it('rejects an owner changing their own role and changes nothing', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({
      members: [member(OWNER_ID, WarehouseRole.OWNER), member('owner-2', WarehouseRole.OWNER)],
      changes,
    });

    await expect(
      useCase.execute({
        actorUserId: OWNER_ID,
        warehouseId: 'wh-1',
        userId: OWNER_ID,
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(CannotModifySelfError);
    expect(changes).toEqual([]);
  });

  it('rejects demoting the last owner with LastOwnerError', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({
      roles: { [OBSERVER_ID]: WarehouseRole.OWNER, [OWNER_ID]: WarehouseRole.OWNER },
      members: [member(OWNER_ID, WarehouseRole.OWNER)],
      changes,
    });

    await expect(
      useCase.execute({
        actorUserId: OBSERVER_ID,
        warehouseId: 'wh-1',
        userId: OWNER_ID,
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(LastOwnerError);
    expect(changes).toEqual(['lock']);
  });

  it('rejects a target that is not an active member', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({ members: [member(OWNER_ID, WarehouseRole.OWNER)], changes });

    await expect(
      useCase.execute({
        actorUserId: OWNER_ID,
        warehouseId: 'wh-1',
        userId: 'ghost',
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(MemberNotFoundError);
    expect(changes).toEqual(['lock']);
  });

  it('rejects an observer with WarehouseForbiddenError', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({
      roles: { [OBSERVER_ID]: WarehouseRole.OBSERVER },
      members: [member(OWNER_ID, WarehouseRole.OWNER), member(OBSERVER_ID, WarehouseRole.OBSERVER)],
      changes,
    });

    await expect(
      useCase.execute({
        actorUserId: OBSERVER_ID,
        warehouseId: 'wh-1',
        userId: OWNER_ID,
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(WarehouseForbiddenError);
    expect(changes).toEqual([]);
  });

  it('rejects a non-member actor with WarehouseNotFoundError', async () => {
    const changes: string[] = [];
    const useCase = createUseCase({
      roles: {},
      members: [member(OWNER_ID, WarehouseRole.OWNER)],
      changes,
    });

    await expect(
      useCase.execute({
        actorUserId: 'stranger',
        warehouseId: 'wh-1',
        userId: OWNER_ID,
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(WarehouseNotFoundError);
    expect(changes).toEqual([]);
  });
});
