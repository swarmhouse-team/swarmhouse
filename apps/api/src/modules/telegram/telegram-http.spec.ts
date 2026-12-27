import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { AuthService } from '../../auth/auth.service';
import { AuthGuard } from '../../common/auth/auth.guard';
import { httpProviders } from '../../common/http/http.providers';
import { TelegramModule } from './telegram.module';
import { TelegramService } from './telegram.service';

let app: INestApplication;
const secret = 'test-secret';
const service = {
  confirm: vi.fn(),
  unlinkChat: vi.fn(),
  status: vi.fn().mockResolvedValue({ linked: false }),
};
const payload = { token: 'A'.repeat(43), chatId: '123', username: null };

beforeAll(async () => {
  const module = await Test.createTestingModule({
    imports: [TelegramModule],
    providers: [
      ...httpProviders,
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: AuthService, useValue: { verifyAccessToken: () => ({ sub: 'user-1' }) } },
    ],
  })
    .overrideProvider(ConfigService)
    .useValue(new ConfigService({ BOT_INTERNAL_SECRET: secret }))
    .overrideProvider(TelegramService)
    .useValue(service)
    .compile();
  app = module.createNestApplication();
  await app.init();
});
afterAll(async () => {
  await app?.close();
});

it('требует авторизацию для статуса, выпуска ссылки и отвязки в профиле', async () => {
  const http = request(app.getHttpServer());
  await http.get('/telegram/status').expect(401);
  await http.post('/telegram/link-token').expect(401);
  await http.delete('/telegram/link').expect(401);
  await http
    .get('/telegram/status')
    .set('Authorization', 'Bearer test')
    .expect(200, { linked: false });
  expect(service.status).toHaveBeenCalledWith('user-1');
});

it('защищает обе внутренние команды и проверяет данные бота', async () => {
  const http = request(app.getHttpServer());
  for (const command of ['confirm', 'unlink']) {
    await http
      .post('/internal/telegram/' + command)
      .send(payload)
      .expect(401);
    await http
      .post('/internal/telegram/' + command)
      .set('X-Bot-Internal-Secret', 'wrong')
      .send(payload)
      .expect(401);
  }
  await http
    .post('/internal/telegram/confirm')
    .set('X-Bot-Internal-Secret', secret)
    .send({})
    .expect(400);
  await http
    .post('/internal/telegram/confirm')
    .set('X-Bot-Internal-Secret', secret)
    .send(payload)
    .expect(204);
  expect(service.confirm).toHaveBeenCalledWith(payload);
  await http
    .post('/internal/telegram/unlink')
    .set('X-Bot-Internal-Secret', secret)
    .send({ chatId: '123' })
    .expect(204);
  expect(service.unlinkChat).toHaveBeenCalledWith('123');
});
