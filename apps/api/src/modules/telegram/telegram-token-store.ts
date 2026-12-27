import {
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { redisClientOptions } from '../../cache/infrastructure/redis/redis-cache';
import { TelegramLinkTokens } from './telegram-link-tokens';

@Injectable()
export class TelegramTokenStore implements OnModuleInit, OnModuleDestroy {
  private redis?: Redis;
  private tokens?: TelegramLinkTokens;

  constructor(private readonly config: ConfigService) {}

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

  get active(): TelegramLinkTokens {
    if (!this.tokens) throw new ServiceUnavailableException('Telegram не настроен');
    return this.tokens;
  }
}
