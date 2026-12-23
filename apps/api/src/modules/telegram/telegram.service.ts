import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TelegramConfirmRequest, TelegramStatus } from '@robots/shared';

import { PrismaService } from '../../prisma/prisma.service';
import { TelegramTokenStore } from './telegram-token-store';

@Injectable()
export class TelegramService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly store: TelegramTokenStore,
  ) {}

  async link(userId: string) {
    const token = await this.store.active.issue(userId);
    return {
      url: `https://t.me/${this.config.getOrThrow<string>('TELEGRAM_BOT_USERNAME')}?start=${token}`,
    };
  }

  async status(userId: string): Promise<TelegramStatus> {
    const account = await this.db.telegramAccount.findUnique({
      where: { userId },
      select: { username: true },
    });
    return account ? { linked: true, username: account.username } : { linked: false };
  }

  async confirm(body: TelegramConfirmRequest) {
    const userId = await this.store.active.consume(body.token);
    if (!userId)
      throw new BadRequestException('Ссылка недействительна или устарела. Запросите новую.');
    const chatId = BigInt(body.chatId);
    const data = { chatId, username: body.username, linkedAt: new Date() };
    await this.db.$transaction([
      this.db.telegramAccount.deleteMany({ where: { chatId, userId: { not: userId } } }),
      this.db.telegramAccount.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      }),
    ]);
  }

  async unlinkUser(userId: string) {
    await this.db.telegramAccount.deleteMany({ where: { userId } });
  }

  async unlinkChat(chatId: string) {
    await this.db.telegramAccount.deleteMany({ where: { chatId: BigInt(chatId) } });
  }
}
