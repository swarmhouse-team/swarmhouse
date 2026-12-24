import { BadRequestException, Injectable, Logger } from '@nestjs/common';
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
    const [removed] = await this.db.$queryRaw<{ chatId: bigint }[]>`
      DELETE FROM "TelegramAccount" WHERE "userId" = ${userId} RETURNING "chatId"
    `;
    if (!removed) return;
    const token = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    let reason = 'токен отсутствует в конфигурации API';
    try {
      if (token) {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: removed.chatId.toString(),
            text: 'Telegram отвязан от Swarmhouse через профиль. Чтобы привязать его снова, нажмите «Привязать Telegram» в профиле.',
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) return;
        const reply = await response.json().catch(() => null);
        const knownReasons = [
          'Bad Request: chat not found',
          'Forbidden: bot was blocked by the user',
          'Forbidden: user is deactivated',
          'Unauthorized',
        ];
        reason = `HTTP ${response.status}`;
        if (
          reply &&
          typeof reply === 'object' &&
          'description' in reply &&
          typeof reply.description === 'string' &&
          knownReasons.includes(reply.description)
        ) {
          reason += ` (${reply.description})`;
        }
      }
    } catch (error) {
      reason =
        error instanceof Error && error.name === 'TimeoutError' ? 'тайм-аут' : 'ошибка соединения';
    }
    Logger.warn(
      `Привязка удалена, но подтверждение в Telegram доставить не удалось: ${reason}.`,
      'TelegramService',
    );
  }

  async unlinkChat(chatId: string) {
    await this.db.telegramAccount.deleteMany({ where: { chatId: BigInt(chatId) } });
  }

  async chatStatus(chatId: string) {
    const count = await this.db.telegramAccount.count({ where: { chatId: BigInt(chatId) } });
    return { linked: count > 0 };
  }
}
