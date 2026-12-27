import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, expect, it, vi } from 'vitest';

import { TelegramTokenStore } from '../../../src/modules/telegram/telegram-token-store';
import { TelegramService } from '../../../src/modules/telegram/telegram.service';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { disconnectTestPrisma, getTestPrisma } from '../support/test-database';

afterAll(disconnectTestPrisma);

it('переносит чат, заменяет предыдущую привязку получателя и поддерживает оба способа отвязки', async () => {
  const db = getTestPrisma();
  const ids = [randomUUID(), randomUUID()] as const;
  const [first, second] = ids;
  const chatId = String(randomInt(1, 2 ** 46));
  const otherChat = String(BigInt(chatId) + 1n);
  const consume = vi.fn();
  const module = await Test.createTestingModule({
    providers: [
      TelegramService,
      { provide: PrismaService, useValue: db },
      { provide: ConfigService, useValue: { get: () => undefined } },
      { provide: TelegramTokenStore, useValue: { active: { consume } } },
    ],
  }).compile();
  const service = module.get(TelegramService);
  async function confirm(user: string, chat: string, username: string | null) {
    consume.mockResolvedValueOnce(user);
    await service.confirm({ token: randomUUID(), chatId: chat, username });
  }
  try {
    await db.user.createMany({
      data: ids.map((id) => ({ id, email: id + '@example.test', passwordHash: 'test', name: '' })),
    });
    await confirm(first, chatId, 'first');
    await confirm(second, otherChat, 'second');
    await confirm(second, chatId, null);
    expect(await service.status(first)).toEqual({ linked: false });
    expect(await service.status(second)).toEqual({ linked: true, username: null });
    expect(
      await db.telegramAccount.findUnique({ where: { chatId: BigInt(otherChat) } }),
    ).toBeNull();
    await service.unlinkChat(chatId);
    expect(await service.status(second)).toEqual({ linked: false });
    await confirm(first, chatId, 'first');
    await service.unlinkUser(first);
    expect(await service.status(first)).toEqual({ linked: false });
  } finally {
    await db.user.deleteMany({ where: { id: { in: [...ids] } } });
  }
});
