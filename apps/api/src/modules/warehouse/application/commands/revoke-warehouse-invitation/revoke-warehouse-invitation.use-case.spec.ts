import { describe, expect, it } from 'vitest';

import { FakeTransaction } from '../../../../../common/testing/fake-transaction';
import { createRecordingLogger } from '../../../../../common/testing/create-recording-logger';
import { WarehouseMember } from '../../../domain/entities/warehouse-member';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import {
  InvitationNotFoundError,
  WarehouseForbiddenError,
  WarehouseNotFoundError,
} from '../../errors/application.errors';
import { stubInvitations, stubMembers } from '../../testing/stub-warehouse-repositories';
import { WarehouseAccess } from '../../warehouse-access';
import { RevokeWarehouseInvitation } from './revoke-warehouse-invitation.use-case';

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

function createUseCase(options: {
  roles?: Record<string, WarehouseRole>;
  deleteStatus?: 'deleted' | 'not_found';
  deleted: string[];
}): RevokeWarehouseInvitation {
  const { logger } = createRecordingLogger();
  return new RevokeWarehouseInvitation(
    createAccess(options.roles ?? { owner: WarehouseRole.OWNER }),
    new FakeTransaction(logger),
    stubInvitations({
      async delete(warehouseId, invitationId) {
        options.deleted.push(`${warehouseId}:${invitationId}`);
        return { status: options.deleteStatus ?? 'deleted' };
      },
    }),
  );
}

describe('RevokeWarehouseInvitation', () => {
  it('deletes a pending invitation of the warehouse for an owner', async () => {
    const deleted: string[] = [];
    const useCase = createUseCase({ deleted });

    await expect(
      useCase.execute({ actorUserId: 'owner', warehouseId: 'wh-1', invitationId: 'inv-1' }),
    ).resolves.toBeUndefined();
    expect(deleted).toEqual(['wh-1:inv-1']);
  });

  it('rejects an invitation that is missing or belongs to another warehouse', async () => {
    const deleted: string[] = [];
    const useCase = createUseCase({ deleted, deleteStatus: 'not_found' });

    await expect(
      useCase.execute({ actorUserId: 'owner', warehouseId: 'wh-1', invitationId: 'inv-9' }),
    ).rejects.toBeInstanceOf(InvitationNotFoundError);
  });

  it('rejects an observer with WarehouseForbiddenError and deletes nothing', async () => {
    const deleted: string[] = [];
    const useCase = createUseCase({
      roles: { observer: WarehouseRole.OBSERVER },
      deleted,
    });

    await expect(
      useCase.execute({ actorUserId: 'observer', warehouseId: 'wh-1', invitationId: 'inv-1' }),
    ).rejects.toBeInstanceOf(WarehouseForbiddenError);
    expect(deleted).toEqual([]);
  });

  it('rejects a non-member with WarehouseNotFoundError', async () => {
    const deleted: string[] = [];
    const useCase = createUseCase({ roles: {}, deleted });

    await expect(
      useCase.execute({ actorUserId: 'stranger', warehouseId: 'wh-1', invitationId: 'inv-1' }),
    ).rejects.toBeInstanceOf(WarehouseNotFoundError);
    expect(deleted).toEqual([]);
  });
});
