import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { beforeEach, expect, it, vi } from 'vitest';

import { PrismaService } from '../../prisma/prisma.service';
import { TelegramTokenStore } from './telegram-token-store';
import { TelegramService } from './telegram.service';

const tokens = { issue: vi.fn(), consume: vi.fn() };
const accounts = { deleteMany: vi.fn(), upsert: vi.fn() };
const transaction = vi.fn();
const body = { token: 'A'.repeat(43), chatId: '4294967297', username: null };
let service: TelegramService;

beforeEach(async () => {
  vi.resetAllMocks();
  const module = await Test.createTestingModule({
    providers: [
      TelegramService,
      {
        provide: ConfigService,
        useValue: new ConfigService({ TELEGRAM_BOT_USERNAME: 'swarm_bot' }),
      },
      {
        provide: PrismaService,
        useValue: { telegramAccount: accounts, $transaction: transaction },
      },
      { provide: TelegramTokenStore, useValue: { active: tokens } },
    ],
  }).compile();
  service = module.get(TelegramService);
});

it('сохраняет привязку для пользователя из действительного токена', async () => {
  tokens.consume.mockResolvedValue('user-1');
  await service.confirm(body);
  expect(tokens.consume).toHaveBeenCalledWith(body.token);
  const data = { chatId: 4294967297n, username: null, linkedAt: expect.any(Date) };
  expect(accounts.upsert).toHaveBeenCalledWith({
    where: { userId: 'user-1' },
    create: { userId: 'user-1', ...data },
    update: data,
  });
  expect(transaction).toHaveBeenCalledOnce();
});

it('отклоняет повторное подтверждение и сохраняет привязку только один раз', async () => {
  tokens.consume.mockResolvedValueOnce('user-1').mockResolvedValue(null);
  await service.confirm(body);
  await expect(service.confirm(body)).rejects.toThrow(BadRequestException);
  expect(transaction).toHaveBeenCalledTimes(1);
});

it('отклоняет неизвестный токен до обращения к базе', async () => {
  tokens.consume.mockResolvedValue(null);
  await expect(service.confirm(body)).rejects.toThrow('Запросите новую');
  expect(accounts.deleteMany).not.toHaveBeenCalled();
  expect(accounts.upsert).not.toHaveBeenCalled();
});

it('после перевыпуска ссылки принимает только актуальный токен пользователя', async () => {
  const old = 'B'.repeat(43);
  tokens.issue.mockResolvedValueOnce(old).mockResolvedValueOnce(body.token);
  tokens.consume.mockImplementation(async (token) => (token === body.token ? 'user-1' : null));
  for (const token of [old, body.token]) {
    expect(await service.link('user-1')).toEqual({ url: 'https://t.me/swarm_bot?start=' + token });
  }
  await expect(service.confirm({ ...body, token: old })).rejects.toThrow(BadRequestException);
  await service.confirm(body);
  expect(transaction).toHaveBeenCalledTimes(1);
});
