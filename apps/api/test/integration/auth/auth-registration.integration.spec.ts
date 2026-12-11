import { Logger, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { apiErrorSchema, registerResponseSchema } from '@robots/shared';
import { verify } from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuthModule } from '../../../src/auth/auth.module';
import { httpProviders } from '../../../src/common/http/http.providers';
import { PrismaModule } from '../../../src/prisma/prisma.module';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';

const emailPrefix = `registration-${randomUUID()}`;
const password = '  registration password  ';
const emptyProfile = { firstName: '', lastName: '', photoId: null };

describe('registration HTTP on PostgreSQL', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_ACCESS_SECRET: 'registration-test-secret', JWT_ACCESS_TTL: '5m' })],
        }),
        PrismaModule,
        AuthModule,
      ],
      providers: httpProviders,
    })
      .overrideProvider(PrismaService)
      .useValue(getTestPrisma())
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    try {
      await app?.close();
      await getTestPrisma().user.deleteMany({ where: { email: { startsWith: emailPrefix } } });
    } finally {
      await disconnectTestPrisma();
    }
  });

  function register(body: object) {
    return request(app.getHttpServer()).post('/api/auth/register').send(body);
  }

  it('creates an empty profile and a hash, then starts the session only at login', async () => {
    const email = `${emailPrefix}+success@example.com`;
    const suppliedEmail = ` ${email.toUpperCase()} `;
    const response = await register({ email: suppliedEmail, password }).expect(201);
    const { id } = registerResponseSchema.parse(response.body);
    expect(response.body).toEqual({ id, profile: emptyProfile });
    expect(response.headers).not.toHaveProperty('set-cookie');

    const prisma = getTestPrisma();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id },
      include: { profile: true, sessions: true },
    });
    expect(user.email).toBe(email);
    expect(user.profile).toEqual({ userId: id, ...emptyProfile });
    expect(user.sessions).toEqual([]);
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verify(user.passwordHash, password)).toBe(true);

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: suppliedEmail, password })
      .expect(200);
    expect(await prisma.refreshSession.count({ where: { userId: id } })).toBe(1);
  });

  it('returns field errors and writes no user for missing or invalid values', async () => {
    const email = `${emailPrefix}+invalid@example.com`;
    const cases = [
      { body: { password }, path: 'email' },
      { body: { email }, path: 'password' },
      { body: { email: `${emailPrefix}..invalid@example.com`, password }, path: 'email' },
      { body: { email, password: 'a'.repeat(11) }, path: 'password' },
      { body: { email, password: 'a'.repeat(129) }, path: 'password' },
    ];
    for (const { body, path } of cases) {
      const response = await register(body).expect(400);
      expect(apiErrorSchema.parse(response.body)).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [expect.objectContaining({ path })],
      });
    }
    expect(
      await getTestPrisma().user.count({
        where: { email: { in: [email, `${emailPrefix}..invalid@example.com`] } },
      }),
    ).toBe(0);
  });

  it('rejects a normalized duplicate without changing the existing user or profile', async () => {
    const email = `${emailPrefix}+duplicate@example.com`;
    const prisma = getTestPrisma();
    await register({ email, password }).expect(201);
    const before = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { profile: true },
    });
    const response = await register({
      email: ` ${email.toUpperCase()} `,
      password: 'a different password',
    }).expect(409);

    expect(response.body).toEqual({
      code: 'CONFLICT',
      message: 'Регистрация с этим адресом недоступна',
    });
    expect(await prisma.user.findUnique({ where: { email }, include: { profile: true } })).toEqual(
      before,
    );
  });

  it('keeps only one account and profile when two requests race', async () => {
    const email = `${emailPrefix}+concurrent@example.com`;
    const responses = await Promise.all([
      register({ email, password }),
      register({ email: email.toUpperCase(), password }),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(
      await getTestPrisma().user.findMany({ where: { email }, include: { profile: true } }),
    ).toEqual([expect.objectContaining({ profile: expect.objectContaining(emptyProfile) })]);
  });

  it('rolls back the account on a database profile error and allows a retry', async () => {
    const email = `${emailPrefix}+retry@example.com`;
    const prisma = getTestPrisma();
    const errorLog = vi.spyOn(Logger.prototype, 'error');
    // NOT VALID skips existing rows but PostgreSQL enforces the constraint on the new profile.
    await prisma.$executeRaw`
      ALTER TABLE "Profile" ADD CONSTRAINT "registration_test_reject_profile" CHECK (false) NOT VALID
    `;
    try {
      const response = await register({ email, password }).expect(500);
      expect(response.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Не удалось завершить регистрацию. Попробуйте ещё раз.',
      });
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
      expect(errorLog).toHaveBeenCalled();
      const logs = JSON.stringify(errorLog.mock.calls);
      expect(logs).not.toContain(password);
      expect(logs).not.toContain('$argon2id$');
      expect(logs).not.toContain('registration_test_reject_profile');
    } finally {
      errorLog.mockRestore();
      await prisma.$executeRaw`
        ALTER TABLE "Profile" DROP CONSTRAINT "registration_test_reject_profile"
      `;
    }
    await register({ email, password }).expect(201);
  });
});
