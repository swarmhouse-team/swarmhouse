import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  apiErrorSchema,
  createWarehouseResponseSchema,
  listWarehouseInvitationsResponseSchema,
  listWarehouseMembersResponseSchema,
  warehouseInvitationSchema,
  warehouseMemberSchema,
  type CreateWarehouseResponse,
} from '@robots/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { httpProviders } from '../../../src/common/http/http.providers';
import { CachePort } from '../../../src/cache/application/ports/cache.port';
import { MemoryCache } from '../../../src/cache/infrastructure/memory/memory-cache';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { WarehouseModule } from '../../../src/modules/warehouse/warehouse.module';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';
import { cleanWarehouseTables } from './clean-warehouse-tables';

const ABSENT_ID = '99999999-9999-4999-8999-999999999999';
const OWNER_ID = '10000000-0000-4000-8000-000000000001';
const OBSERVER_ID = '10000000-0000-4000-8000-000000000002';
const VISITOR_ID = '10000000-0000-4000-8000-000000000003';
const ALICE_ID = '10000000-0000-4000-8000-000000000004';
const BOB_ID = '10000000-0000-4000-8000-000000000005';
const NEWCOMER_ID = '10000000-0000-4000-8000-000000000006';

const USERS = [
  { id: OWNER_ID, name: 'owner' },
  { id: OBSERVER_ID, name: 'observer' },
  { id: VISITOR_ID, name: 'visitor' },
  { id: ALICE_ID, name: 'alice' },
  { id: BOB_ID, name: 'bob' },
  { id: NEWCOMER_ID, name: 'newcomer' },
];

type Server = Parameters<typeof request>[0];

function emailOf(name: string): string {
  return `${name}@members.fixture.invalid`;
}

describe('warehouse members HTTP on the test database', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_ACCESS_SECRET: 'fixture-secret', JWT_ACCESS_TTL: '5m' })],
        }),
        CqrsModule.forRoot(),
        WarehouseModule,
      ],
      providers: [...httpProviders],
    })
      .overrideProvider(CachePort)
      .useValue(new MemoryCache({ maxEntries: 100 }))
      .overrideProvider(PrismaService)
      .useValue(getTestPrisma())
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  beforeEach(async () => {
    await cleanWarehouseTables();
    for (const user of USERS) {
      await getTestPrisma().user.upsert({
        where: { id: user.id },
        update: {},
        create: {
          id: user.id,
          email: emailOf(user.name),
          name: user.name,
          passwordHash: 'unused',
        },
      });
    }
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  it('lists members and invitations for every member, and hides the warehouse from outsiders', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    await addMember(created.warehouseId, OBSERVER_ID, 'OBSERVER');
    const path = `/api/warehouses/${created.warehouseId}/members`;

    for (const sub of [OWNER_ID, OBSERVER_ID]) {
      const response = await authenticated(server, sub).get(path);

      expect(response.status).toBe(200);
      expect(listWarehouseMembersResponseSchema.parse(response.body)).toEqual({
        members: [
          { userId: OBSERVER_ID, name: 'observer', email: emailOf('observer'), role: 'observer' },
          { userId: OWNER_ID, name: 'owner', email: emailOf('owner'), role: 'owner' },
        ],
        invitations: [],
      });
    }

    const outsider = await authenticated(server, VISITOR_ID).get(path);
    expect(outsider.status).toBe(404);
    expect(apiErrorSchema.parse(outsider.body)).toEqual({
      code: 'WAREHOUSE_NOT_FOUND',
      message: 'Warehouse was not found',
    });
  });

  it('invites an email as a pending invitation without creating a membership', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    const path = `/api/warehouses/${created.warehouseId}/invitations`;

    const response = await authenticated(server)
      .post(path)
      .send({ email: 'Newcomer@Members.Fixture.invalid', role: 'observer' });

    expect(response.status).toBe(201);
    const invitation = warehouseInvitationSchema.parse(response.body);
    expect(invitation).toEqual({
      invitationId: invitation.invitationId,
      email: 'newcomer@members.fixture.invalid',
      role: 'observer',
      status: 'pending',
    });

    const row = await getTestPrisma().warehouseInvitation.findUniqueOrThrow({
      where: { id: invitation.invitationId },
    });
    expect(row).toMatchObject({
      warehouseId: created.warehouseId,
      email: 'newcomer@members.fixture.invalid',
      role: 'OBSERVER',
      invitedBy: OWNER_ID,
    });
    expect(
      await getTestPrisma().warehouseMember.count({ where: { warehouseId: created.warehouseId } }),
    ).toBe(1);

    const listed = await authenticated(server).get(path);
    expect(listed.status).toBe(200);
    expect(listWarehouseInvitationsResponseSchema.parse(listed.body)).toEqual({
      invitations: [invitation],
    });
  });

  it('rejects an email that is not a registered user and stores nothing', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);

    const response = await authenticated(server)
      .post(`/api/warehouses/${created.warehouseId}/invitations`)
      .send({ email: 'ghost@members.fixture.invalid', role: 'observer' });

    expect(response.status).toBe(422);
    expect(apiErrorSchema.parse(response.body)).toEqual({
      code: 'USER_NOT_REGISTERED',
      message: 'User with this email is not registered',
    });
    expect(await getTestPrisma().warehouseInvitation.count()).toBe(0);
  });

  it('rejects an email that is already a member or already invited', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    await addMember(created.warehouseId, OBSERVER_ID, 'OBSERVER');
    const path = `/api/warehouses/${created.warehouseId}/invitations`;
    const invite = (email: string) =>
      authenticated(server).post(path).send({ email, role: 'observer' });

    await invite('newcomer@members.fixture.invalid').expect(201);

    const duplicateInvitation = await invite('NEWCOMER@members.fixture.invalid');
    expect(duplicateInvitation.status).toBe(409);
    expect(apiErrorSchema.parse(duplicateInvitation.body)).toEqual({
      code: 'INVITATION_ALREADY_EXISTS',
      message: 'Warehouse invitation already exists',
    });

    const duplicateMember = await invite(emailOf('observer'));
    expect(duplicateMember.status).toBe(409);
    expect(apiErrorSchema.parse(duplicateMember.body)).toEqual({
      code: 'MEMBER_ALREADY_EXISTS',
      message: 'Warehouse member already exists',
    });

    expect(
      await getTestPrisma().warehouseInvitation.count({
        where: { warehouseId: created.warehouseId },
      }),
    ).toBe(1);
  });

  it('invites only as an owner, returns 404 to outsiders and 400 for invalid input', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    await addMember(created.warehouseId, OBSERVER_ID, 'OBSERVER');
    const path = `/api/warehouses/${created.warehouseId}/invitations`;
    const body = { email: 'newcomer@members.fixture.invalid', role: 'observer' };

    const observer = await authenticated(server, OBSERVER_ID).post(path).send(body);
    expect(observer.status).toBe(403);
    expect(apiErrorSchema.parse(observer.body)).toEqual({
      code: 'FORBIDDEN',
      message: 'Warehouse owner role required',
    });

    const outsider = await authenticated(server, VISITOR_ID).post(path).send(body);
    expect(outsider.status).toBe(404);
    expect(apiErrorSchema.parse(outsider.body).code).toBe('WAREHOUSE_NOT_FOUND');

    for (const invalid of [
      { email: 'not-an-email', role: 'observer' },
      { email: 'newcomer@members.fixture.invalid', role: 'admin' },
      { email: 'newcomer@members.fixture.invalid', role: 'observer', extra: true },
    ]) {
      const response = await authenticated(server).post(path).send(invalid);
      expect(response.status).toBe(400);
      expect(apiErrorSchema.parse(response.body).code).toBe('VALIDATION_ERROR');
    }

    const badPath = await authenticated(server).post('/api/warehouses/wh-1/invitations').send(body);
    expect(badPath.status).toBe(400);
    expect(apiErrorSchema.parse(badPath.body).code).toBe('VALIDATION_ERROR');

    expect(await getTestPrisma().warehouseInvitation.count()).toBe(0);
  });

  it('revokes a pending invitation of the same warehouse and returns 404 otherwise', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    const other = await createWarehouse(server, 'other');
    const invitation = warehouseInvitationSchema.parse(
      (
        await authenticated(server)
          .post(`/api/warehouses/${created.warehouseId}/invitations`)
          .send({ email: 'newcomer@members.fixture.invalid', role: 'observer' })
          .expect(201)
      ).body,
    );
    const route = (warehouseId: string, invitationId: string) =>
      `/api/warehouses/${warehouseId}/invitations/${invitationId}`;

    const wrongWarehouse = await authenticated(server).delete(
      route(other.warehouseId, invitation.invitationId),
    );
    expect(wrongWarehouse.status).toBe(404);
    expect(apiErrorSchema.parse(wrongWarehouse.body)).toEqual({
      code: 'INVITATION_NOT_FOUND',
      message: 'Warehouse invitation was not found',
    });

    const absent = await authenticated(server).delete(route(created.warehouseId, ABSENT_ID));
    expect(absent.status).toBe(404);
    expect(apiErrorSchema.parse(absent.body).code).toBe('INVITATION_NOT_FOUND');

    await addMember(created.warehouseId, OBSERVER_ID, 'OBSERVER');
    const asObserver = await authenticated(server, OBSERVER_ID).delete(
      route(created.warehouseId, invitation.invitationId),
    );
    expect(asObserver.status).toBe(403);

    const revoked = await authenticated(server).delete(
      route(created.warehouseId, invitation.invitationId),
    );
    expect(revoked.status).toBe(204);
    expect(revoked.text).toBe('');
    expect(
      await getTestPrisma().warehouseInvitation.findUnique({
        where: { id: invitation.invitationId },
      }),
    ).toBeNull();

    const again = await authenticated(server).delete(
      route(created.warehouseId, invitation.invitationId),
    );
    expect(again.status).toBe(404);
  });

  it('changes the role of another member, rejects self changes and the last owner', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    await addMember(created.warehouseId, ALICE_ID, 'OWNER');
    await addMember(created.warehouseId, BOB_ID, 'OBSERVER');
    const route = (userId: string) => `/api/warehouses/${created.warehouseId}/members/${userId}`;

    const promoted = await authenticated(server).patch(route(BOB_ID)).send({ role: 'owner' });
    expect(promoted.status).toBe(200);
    expect(warehouseMemberSchema.parse(promoted.body)).toEqual({
      userId: BOB_ID,
      name: 'bob',
      email: emailOf('bob'),
      role: 'owner',
    });
    expect(await memberRole(created.warehouseId, BOB_ID)).toBe('OWNER');

    const self = await authenticated(server).patch(route(OWNER_ID)).send({ role: 'observer' });
    expect(self.status).toBe(422);
    expect(apiErrorSchema.parse(self.body).code).toBe('CANNOT_MODIFY_SELF');
    expect(await memberRole(created.warehouseId, OWNER_ID)).toBe('OWNER');

    const absent = await authenticated(server).patch(route(VISITOR_ID)).send({ role: 'owner' });
    expect(absent.status).toBe(404);
    expect(apiErrorSchema.parse(absent.body).code).toBe('MEMBER_NOT_FOUND');

    await addMember(created.warehouseId, VISITOR_ID, 'OBSERVER');
    await addMember(created.warehouseId, OBSERVER_ID, 'OBSERVER');
    const asObserver = await authenticated(server, OBSERVER_ID)
      .patch(route(VISITOR_ID))
      .send({ role: 'owner' });
    expect(asObserver.status).toBe(403);

    const invalid = await authenticated(server).patch(route(VISITOR_ID)).send({ role: 'admin' });
    expect(invalid.status).toBe(400);
    expect(apiErrorSchema.parse(invalid.body).code).toBe('VALIDATION_ERROR');
  });

  it('removes another member, keeps the membership of the actor, and rejects self removal', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    await addMember(created.warehouseId, BOB_ID, 'OBSERVER');
    const route = (userId: string) => `/api/warehouses/${created.warehouseId}/members/${userId}`;

    const self = await authenticated(server).delete(route(OWNER_ID));
    expect(self.status).toBe(422);
    expect(apiErrorSchema.parse(self.body).code).toBe('CANNOT_MODIFY_SELF');
    expect(await memberRole(created.warehouseId, OWNER_ID)).toBe('OWNER');

    const absent = await authenticated(server).delete(route(VISITOR_ID));
    expect(absent.status).toBe(404);
    expect(apiErrorSchema.parse(absent.body).code).toBe('MEMBER_NOT_FOUND');

    const asObserver = await authenticated(server, BOB_ID).delete(route(OWNER_ID));
    expect(asObserver.status).toBe(403);

    const removed = await authenticated(server).delete(route(BOB_ID));
    expect(removed.status).toBe(204);
    expect(removed.text).toBe('');
    expect(await memberRole(created.warehouseId, BOB_ID)).toBeNull();
    expect(await memberRole(created.warehouseId, OWNER_ID)).toBe('OWNER');
  });

  it('unauthenticated requests are rejected with 401', async () => {
    const server = app.getHttpServer();
    const created = await createWarehouse(server);
    const base = `/api/warehouses/${created.warehouseId}`;

    for (const call of [
      request(server).get(`${base}/members`),
      request(server).get(`${base}/invitations`),
      request(server).post(`${base}/invitations`).send({ email: 'a@b.invalid', role: 'observer' }),
      request(server).delete(`${base}/invitations/${ABSENT_ID}`),
      request(server).patch(`${base}/members/${OWNER_ID}`).send({ role: 'observer' }),
      request(server).delete(`${base}/members/${OWNER_ID}`),
    ])
      await call.expect(401);
  });
});

async function createWarehouse(server: Server, name = 'dock'): Promise<CreateWarehouseResponse> {
  const response = await authenticated(server).post('/api/warehouses').send({ name });
  expect(response.status).toBe(201);
  return createWarehouseResponseSchema.parse(response.body);
}

async function addMember(
  warehouseId: string,
  userId: string,
  role: 'OWNER' | 'OBSERVER',
): Promise<void> {
  await getTestPrisma().warehouseMember.create({ data: { warehouseId, userId, role } });
}

async function memberRole(warehouseId: string, userId: string): Promise<string | null> {
  const row = await getTestPrisma().warehouseMember.findUnique({
    where: { warehouseId_userId: { warehouseId, userId } },
  });
  return row?.role ?? null;
}

function authenticated(server: Server, sub = OWNER_ID) {
  const jwt = new JwtService({ secret: 'fixture-secret' });
  const user = USERS.find((candidate) => candidate.id === sub);
  if (!user) {
    throw new Error('Unknown fixture user');
  }
  return request
    .agent(server)
    .set(
      'Authorization',
      'Bearer ' + jwt.sign({ sub, email: emailOf(user.name) }, { expiresIn: 300 }),
    );
}
