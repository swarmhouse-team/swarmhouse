import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TelegramConfirmRequest, TelegramStatus } from '@robots/shared';
import Redis from 'ioredis';

import { redisClientOptions } from '../../cache/infrastructure/redis/redis-cache';
import { PrismaService } from '../../prisma/prisma.service';
import { TelegramLinkTokens } from './telegram-link-tokens';

@Injectable()
export class TelegramService implements OnModuleInit, OnModuleDestroy {
  private redis?: Redis;
  private tokens?: TelegramLinkTokens;

  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    if (!this.config.get('TELEGRAM_BOT_USERNAME')) return;
    this.redis = new Redis(this.config.getOrThrow<string>('REDIS_URL'), redisClientOptions());
    this.redis.on('error', () => {}); // Ошибки команд получает вызывающий код.
    await this.redis.connect();
    this.tokens = new TelegramLinkTokens(this.redis);
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }

  async link(userId: string) {
    if (!this.tokens) throw new ServiceUnavailableException('Telegram не настроен');
    const token = await this.tokens.issue(userId);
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
    if (!this.tokens) throw new ServiceUnavailableException('Telegram не настроен');
    const userId = await this.tokens.consume(body.token);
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
