import { describe, expect, it } from 'vitest';

import { FakeTransaction } from '../../../../../common/testing/fake-transaction';
import { createRecordingLogger } from '../../../../../common/testing/create-recording-logger';
import { WarehouseMember } from '../../../domain/entities/warehouse-member';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import {
  InvitationAlreadyExistsError,
  MemberAlreadyExistsError,
  UserNotRegisteredError,
  WarehouseForbiddenError,
  WarehouseNotFoundError,
} from '../../errors/application.errors';
import type {
  StoredWarehouseInvitation,
  WarehouseInvitationRepository,
} from '../../ports/repositories/warehouse-invitation.repository';
import type { StoredWarehouseMember } from '../../ports/repositories/warehouse-member.repository';
import { stubInvitations, stubMembers, stubUsers } from '../../testing/stub-warehouse-repositories';
import { WarehouseAccess } from '../../warehouse-access';
import { InviteWarehouseMember } from './invite-warehouse-member.use-case';

const createdAt = new Date('2026-02-01T10:00:00.000Z');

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
  activeMembers?: StoredWarehouseMember[];
  pending?: StoredWarehouseInvitation | null;
  insertResult?: boolean;
  inserted?: StoredWarehouseInvitation[];
  registeredEmails?: string[];
}): InviteWarehouseMember {
  const { logger } = createRecordingLogger();
  const invitations: WarehouseInvitationRepository = stubInvitations({
    async findByEmail() {
      return options.pending ?? null;
    },
    async insert(invitation) {
      options.inserted?.push(invitation);
      return options.insertResult ?? true;
    },
  });
  return new InviteWarehouseMember(
    createAccess(options.roles ?? { owner: WarehouseRole.OWNER }),
    new FakeTransaction(logger),
    stubMembers({
      async listActive() {
        return options.activeMembers ?? [];
      },
    }),
    invitations,
    stubUsers({
      async existsByEmail(email) {
        return (options.registeredEmails ?? ['new@example.com', 'new.person@example.com']).includes(
          email,
        );
      },
    }),
    { next: () => 'inv-new' },
    { now: () => createdAt },
  );
}

describe('InviteWarehouseMember', () => {
  it('stores a pending invitation with a normalized email and the requested role', async () => {
    const inserted: StoredWarehouseInvitation[] = [];
    const useCase = createUseCase({ inserted });

    const result = await useCase.execute({
      actorUserId: 'owner',
      warehouseId: 'wh-1',
      email: '  New.Person@Example.COM ',
      role: WarehouseRole.OBSERVER,
    });

    const expected = {
      id: 'inv-new',
      warehouseId: 'wh-1',
      email: 'new.person@example.com',
      role: WarehouseRole.OBSERVER,
      invitedBy: 'owner',
      createdAt,
    };
    expect(result).toEqual(expected);
    expect(inserted).toEqual([expected]);
  });

  it('rejects an email that is not a registered user and stores nothing', async () => {
    const inserted: StoredWarehouseInvitation[] = [];
    const useCase = createUseCase({ inserted, registeredEmails: [] });

    await expect(
      useCase.execute({
        actorUserId: 'owner',
        warehouseId: 'wh-1',
        email: 'Ghost@example.com',
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(UserNotRegisteredError);
    expect(inserted).toEqual([]);
  });

  it('rejects an observer with WarehouseForbiddenError and stores nothing', async () => {
    const inserted: StoredWarehouseInvitation[] = [];
    const useCase = createUseCase({
      roles: { observer: WarehouseRole.OBSERVER },
      inserted,
    });

    await expect(
      useCase.execute({
        actorUserId: 'observer',
        warehouseId: 'wh-1',
        email: 'new@example.com',
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(WarehouseForbiddenError);
    expect(inserted).toEqual([]);
  });

  it('rejects a non-member with WarehouseNotFoundError', async () => {
    const useCase = createUseCase({ roles: {} });

    await expect(
      useCase.execute({
        actorUserId: 'stranger',
        warehouseId: 'wh-1',
        email: 'new@example.com',
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(WarehouseNotFoundError);
  });

  it('rejects an email that already belongs to an active member, ignoring case', async () => {
    const inserted: StoredWarehouseInvitation[] = [];
    const useCase = createUseCase({
      inserted,
      activeMembers: [
        {
          warehouseId: 'wh-1',
          userId: 'user-2',
          name: 'Member',
          email: 'member@example.com',
          role: WarehouseRole.OBSERVER,
        },
      ],
      registeredEmails: ['member@example.com'],
    });

    await expect(
      useCase.execute({
        actorUserId: 'owner',
        warehouseId: 'wh-1',
        email: 'MEMBER@example.com',
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(MemberAlreadyExistsError);
    expect(inserted).toEqual([]);
  });

  it('rejects an email that already has a pending invitation', async () => {
    const inserted: StoredWarehouseInvitation[] = [];
    const useCase = createUseCase({
      inserted,
      pending: {
        id: 'inv-old',
        warehouseId: 'wh-1',
        email: 'new@example.com',
        role: WarehouseRole.OBSERVER,
        invitedBy: 'owner',
        createdAt,
      },
    });

    await expect(
      useCase.execute({
        actorUserId: 'owner',
        warehouseId: 'wh-1',
        email: 'new@example.com',
        role: WarehouseRole.OWNER,
      }),
    ).rejects.toBeInstanceOf(InvitationAlreadyExistsError);
    expect(inserted).toEqual([]);
  });

  it('rejects when the unique index reports a concurrent duplicate', async () => {
    const useCase = createUseCase({ insertResult: false });

    await expect(
      useCase.execute({
        actorUserId: 'owner',
        warehouseId: 'wh-1',
        email: 'new@example.com',
        role: WarehouseRole.OBSERVER,
      }),
    ).rejects.toBeInstanceOf(InvitationAlreadyExistsError);
  });
});
