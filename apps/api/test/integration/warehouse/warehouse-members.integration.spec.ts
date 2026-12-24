import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaTransaction } from '../../../src/common/infrastructure/prisma-transaction';
import { createRecordingLogger } from '../../../src/common/testing/create-recording-logger';
import { Warehouse } from '../../../src/modules/warehouse/domain/entities/warehouse';
import { WarehouseMember } from '../../../src/modules/warehouse/domain/entities/warehouse-member';
import { WarehouseRole } from '../../../src/modules/warehouse/domain/enums/warehouse-role';
import { PrismaWarehouseInvitationRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse-invitation.repository';
import { PrismaWarehouseMemberRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse-member.repository';
import { PrismaWarehouseRepository } from '../../../src/modules/warehouse/infrastructure/prisma/repositories/prisma-warehouse.repository';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from './clean-warehouse-tables';

const WAREHOUSE_ID = '11111111-1111-4111-8111-11111111111a';
const OTHER_WAREHOUSE_ID = '11111111-1111-4111-8111-11111111111b';
const RECORDED_AT = new Date('2026-01-01T00:00:00.000Z');
const INVITATION_A = '55555555-5555-7555-8555-55555555555a';
const INVITATION_B = '55555555-5555-7555-8555-55555555555b';
const INVITATION_OTHER = '55555555-5555-7555-8555-55555555555c';

describe('Prisma warehouse member and invitation repositories', () => {
  let transaction: PrismaTransaction;
  let warehouses: PrismaWarehouseRepository;
  let members: PrismaWarehouseMemberRepository;
  let invitations: PrismaWarehouseInvitationRepository;

  beforeEach(async () => {
    transaction = new PrismaTransaction(getTestPrisma(), createRecordingLogger().logger);
    warehouses = new PrismaWarehouseRepository(transaction);
    members = new PrismaWarehouseMemberRepository(transaction);
    invitations = new PrismaWarehouseInvitationRepository(transaction);
    await cleanWarehouseTables();
    await warehouses.insert(Warehouse.create(WAREHOUSE_ID, 'Main'), RECORDED_AT);
    await warehouses.insert(Warehouse.create(OTHER_WAREHOUSE_ID, 'Other'), RECORDED_AT);
    await members.insert(new WarehouseMember(WAREHOUSE_ID, 'owner', WarehouseRole.OWNER));
    await members.insert(new WarehouseMember(WAREHOUSE_ID, 'observer', WarehouseRole.OBSERVER));
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('lists active members by name with email and role', async () => {
    expect(await members.listActive(WAREHOUSE_ID)).toEqual([
      {
        warehouseId: WAREHOUSE_ID,
        userId: 'observer',
        name: 'observer',
        email: 'observer@fixture.invalid',
        role: WarehouseRole.OBSERVER,
      },
      {
        warehouseId: WAREHOUSE_ID,
        userId: 'owner',
        name: 'owner',
        email: 'owner@fixture.invalid',
        role: WarehouseRole.OWNER,
      },
    ]);
  });

  it('counts only owners of the given warehouse', async () => {
    expect(await members.countOwners(WAREHOUSE_ID)).toBe(1);
    expect(await members.countOwners(OTHER_WAREHOUSE_ID)).toBe(0);
  });

  it('changes the role of an existing member and never inserts', async () => {
    expect(await members.changeRole(WAREHOUSE_ID, 'observer', WarehouseRole.OWNER)).toEqual({
      status: 'done',
    });
    expect(await members.find(WAREHOUSE_ID, 'observer')).toEqual(
      new WarehouseMember(WAREHOUSE_ID, 'observer', WarehouseRole.OWNER),
    );
    expect(await members.changeRole(OTHER_WAREHOUSE_ID, 'observer', WarehouseRole.OWNER)).toEqual({
      status: 'not_found',
    });
    expect(await members.find(OTHER_WAREHOUSE_ID, 'observer')).toBeNull();
  });

  it('deletes an existing membership but keeps the user record', async () => {
    expect(await members.delete(WAREHOUSE_ID, 'observer')).toEqual({ status: 'done' });
    expect(await members.find(WAREHOUSE_ID, 'observer')).toBeNull();
    expect(await getTestPrisma().user.findUnique({ where: { id: 'observer' } })).not.toBeNull();
    expect(await members.delete(WAREHOUSE_ID, 'observer')).toEqual({ status: 'not_found' });
  });

  it('takes the owner-change lock only inside a transaction', async () => {
    await expect(members.lockWarehouseForOwnerChange(WAREHOUSE_ID)).rejects.toThrow(
      'active transaction',
    );
    await transaction.run(async () => {
      await expect(members.lockWarehouseForOwnerChange(WAREHOUSE_ID)).resolves.toBeUndefined();
    });
  });

  it('inserts an invitation once per email and reports the duplicate as false', async () => {
    const invitation = {
      id: INVITATION_A,
      warehouseId: WAREHOUSE_ID,
      email: 'new@example.com',
      role: WarehouseRole.OBSERVER,
      invitedBy: 'owner',
      createdAt: RECORDED_AT,
    };

    expect(await invitations.insert(invitation)).toBe(true);
    expect(await invitations.insert({ ...invitation, id: INVITATION_B })).toBe(false);
    expect(await invitations.findByEmail(WAREHOUSE_ID, 'new@example.com')).toEqual(invitation);
  });

  it('allows the same email in a different warehouse', async () => {
    const base = {
      email: 'new@example.com',
      role: WarehouseRole.OBSERVER,
      invitedBy: 'owner',
      createdAt: RECORDED_AT,
    };

    expect(await invitations.insert({ ...base, id: INVITATION_A, warehouseId: WAREHOUSE_ID })).toBe(
      true,
    );
    expect(
      await invitations.insert({
        ...base,
        id: INVITATION_OTHER,
        warehouseId: OTHER_WAREHOUSE_ID,
      }),
    ).toBe(true);
  });

  it('lists, finds and deletes invitations only inside their warehouse', async () => {
    await invitations.insert({
      id: INVITATION_B,
      warehouseId: WAREHOUSE_ID,
      email: 'b@example.com',
      role: WarehouseRole.OWNER,
      invitedBy: 'owner',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    });
    await invitations.insert({
      id: INVITATION_A,
      warehouseId: WAREHOUSE_ID,
      email: 'a@example.com',
      role: WarehouseRole.OBSERVER,
      invitedBy: 'owner',
      createdAt: RECORDED_AT,
    });
    await invitations.insert({
      id: INVITATION_OTHER,
      warehouseId: OTHER_WAREHOUSE_ID,
      email: 'c@example.com',
      role: WarehouseRole.OBSERVER,
      invitedBy: 'owner',
      createdAt: RECORDED_AT,
    });

    expect((await invitations.listForWarehouse(WAREHOUSE_ID)).map((row) => row.id)).toEqual([
      INVITATION_A,
      INVITATION_B,
    ]);
    expect(await invitations.findById(WAREHOUSE_ID, INVITATION_OTHER)).toBeNull();
    expect(await invitations.delete(WAREHOUSE_ID, INVITATION_OTHER)).toEqual({
      status: 'not_found',
    });
    expect(await invitations.delete(WAREHOUSE_ID, INVITATION_A)).toEqual({ status: 'deleted' });
    expect(await invitations.findById(WAREHOUSE_ID, INVITATION_A)).toBeNull();
  });
});
