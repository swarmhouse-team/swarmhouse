import { Logger, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { hash } from 'argon2';
import cookieParser from 'cookie-parser';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { httpProviders } from '../common/http/http.providers';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

import { AuthController } from './auth.controller';
import { AuthGuard } from '../common/auth/auth.guard';
import { AuthService } from './auth.service';

vi.mock('argon2', async (importOriginal) => {
  const argon2 = await importOriginal<typeof import('argon2')>();
  return { ...argon2, hash: vi.fn(argon2.hash) };
});

const PASSWORD = '123456';
const USER: User = {
  id: 'user-1',
  email: 'dispatcher@swarmhouse.local',
  name: 'dispatcher',
  createdAt: new Date('2026-09-12T10:00:00.000Z'),
  passwordHash: '',
};

describe('Аутентификация: HTTP', () => {
  let app: INestApplication;
  let refreshCookie: string;
  let accessToken: string;

  beforeAll(async () => {
    USER.passwordHash = await hash(PASSWORD);

    // В памяти: пользователь и сессии с sha256-хешем.
    const sessions = new Map<
      string,
      { id: string; userId: string; tokenHash: string; expiresAt: Date }
    >();
    const prismaMock = {
      user: {
        findUnique: ({ where }: { where: { email?: string; id?: string } }) =>
          Promise.resolve(where.email === USER.email || where.id === USER.id ? USER : null),
      },
      refreshSession: {
        create: ({ data }: { data: { userId: string; tokenHash: string; expiresAt: Date } }) => {
          const id = `session-${sessions.size + 1}`;
          const row = { id, ...data };
          sessions.set(id, row);
          return Promise.resolve(row);
        },
        findUnique: ({ where }: { where: { id: string } }) =>
          Promise.resolve(
            sessions.has(where.id) ? { ...sessions.get(where.id), user: USER } : null,
          ),
        delete: ({ where }: { where: { id: string } }) => {
          sessions.delete(where.id);
          return Promise.resolve({});
        },
        deleteMany: ({ where }: { where: { id: string } }) => {
          sessions.delete(where.id);
          return Promise.resolve({ count: 1 });
        },
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_ACCESS_SECRET: 'test-secret', JWT_ACCESS_TTL: '15m' })],
        }),
        JwtModule.register({ secret: 'test-secret', signOptions: { expiresIn: '15m' } }),
      ],
      controllers: [AuthController],
      providers: [
        ...httpProviders,
        AuthService,
        Reflector,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('Swagger documents the public registration request and responses', () => {
    const config = new DocumentBuilder().setTitle('Auth API').build();
    const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
    const operation = document.paths['/api/auth/register']?.post;

    expect(operation?.security ?? []).toEqual([]);
    expect(Object.keys(operation?.responses ?? {}).sort()).toEqual(['201', '400', '409', '500']);
    expect(operation?.requestBody).toMatchObject({
      required: true,
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/RegisterRequestDto' } },
      },
    });
    expect(document.components?.schemas?.RegisterRequestDto).toMatchObject({
      required: ['email', 'password'],
      properties: {
        email: { format: 'email', maxLength: 254 },
        password: { minLength: 12, maxLength: 128, format: 'password', writeOnly: true },
      },
    });
    expect(document.components?.schemas?.RegisterResponseDto).toMatchObject({
      required: ['id'],
    });
  });

  it('registration returns a safe 400 for malformed JSON containing a password', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .type('json')
      .send('{"password": secret-value}')
      .expect(400);

    expect(response.body).toEqual({ code: 'BAD_REQUEST', message: 'Некорректный запрос' });
  });

  it('logs only safe diagnostics when hashing fails', async () => {
    const password = 'registration-password';
    const email = 'registration@example.com';
    vi.mocked(hash).mockRejectedValueOnce(new TypeError(`Failed to hash ${password} for ${email}`));
    const errorLog = vi.spyOn(Logger.prototype, 'error');
    try {
      const response = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({ email, password })
        .expect(500);

      expect(response.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Не удалось завершить регистрацию. Попробуйте ещё раз.',
      });
      expect(errorLog.mock.calls).toEqual([
        [
          {
            errorClass: 'RegistrationFailedError',
            stage: 'hash_password',
            errorName: 'TypeError',
            errorCode: null,
          },
        ],
      ]);
    } finally {
      errorLog.mockRestore();
    }
  });

  it.each([
    ['register', '🔑'.repeat(11), 'too_small'],
    ['register', '🔑'.repeat(129), 'too_big'],
    ['login', '', 'too_small'],
    ['login', '🔑'.repeat(129), 'too_big'],
  ])('%s returns the password length code to the client (%#)', async (route, password, code) => {
    const response = await request(app.getHttpServer())
      .post(`/api/auth/${route}`)
      .send({ email: USER.email, password })
      .expect(400);

    expect(response.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'password', code, message: expect.any(String) }],
    });
  });

  it('login: 200, accessToken в теле, refresh в httpOnly cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: `  ${USER.email.toUpperCase()}  `, password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accessToken: expect.any(String) });
    expect(response.body).not.toHaveProperty('refreshToken');

    const cookie = String(response.headers['set-cookie']?.[0]);
    expect(cookie).toMatch(/^refresh_token=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/auth/);

    accessToken = response.body.accessToken;
    refreshCookie = cookie.split(';')[0] ?? '';
  });

  it('login: неверный пароль → 401 в формате ApiError', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: USER.email, password: 'wrong' });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      code: 'UNAUTHORIZED',
      message: 'Неверный email или пароль',
    });
  });

  it('login: невалидный email → 400 VALIDATION_ERROR', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'not-an-email', password: PASSWORD });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
  });

  it('me: без токена → 401 (глобальный guard)', async () => {
    const response = await request(app.getHttpServer()).get('/api/auth/me');
    expect(response.status).toBe(401);
  });

  it('me: с access-токеном → 200 и профиль', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: USER.id,
      email: USER.email,
      name: USER.name,
      createdAt: '2026-09-12T10:00:00.000Z',
    });
  });

  it('refresh: по cookie → новая пара токенов, старая cookie не работает (ротация)', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', refreshCookie);

    expect(first.status).toBe(200);
    expect(first.body).toEqual({ accessToken: expect.any(String) });
    const rotated = String(first.headers['set-cookie']?.[0]).split(';')[0] ?? '';
    expect(rotated).not.toEqual(refreshCookie);

    const reuse = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', refreshCookie);
    expect(reuse.status).toBe(401);

    refreshCookie = rotated;
  });

  it('refresh: без cookie → 401', async () => {
    const response = await request(app.getHttpServer()).post('/api/auth/refresh');
    expect(response.status).toBe(401);
  });

  it('logout: 204 и cookie очищена; после этого refresh не работает', async () => {
    const logout = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', refreshCookie);

    expect(logout.status).toBe(204);
    expect(String(logout.headers['set-cookie']?.[0])).toMatch(/refresh_token=;/);

    const after = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', refreshCookie);
    expect(after.status).toBe(401);
  });
});
