import { expect, it } from 'vitest';

import {
  telegramConfirmSchema,
  telegramLinkTokenResponseSchema,
  telegramStatusSchema,
  telegramUnlinkSchema,
} from './telegram';

const token = 'A'.repeat(43);

it('допускает привязку личного чата пользователя без публичного имени', () => {
  const request = { token, chatId: '4294967297', username: null };
  expect(telegramConfirmSchema.parse(request)).toEqual(request);
  expect(telegramStatusSchema.parse({ linked: true, username: null }).linked).toBe(true);
});

it('отклоняет токен неверного формата и идентификатор группового чата', () => {
  expect(telegramConfirmSchema.safeParse({ token: '/', chatId: '1', username: null }).success).toBe(
    false,
  );
  expect(telegramUnlinkSchema.safeParse({ chatId: '-1001' }).success).toBe(false);
});

it('принимает ссылку на запуск бота в Telegram и отклоняет ссылку на другой сайт', () => {
  expect(
    telegramLinkTokenResponseSchema.safeParse({ url: `https://t.me/swarm_bot?start=${token}` })
      .success,
  ).toBe(true);
  expect(telegramLinkTokenResponseSchema.safeParse({ url: 'https://example.com' }).success).toBe(
    false,
  );
});
