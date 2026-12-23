import {
  telegramConfirmSchema,
  type TelegramConfirmRequest,
  type TelegramUnlinkRequest,
} from '@robots/shared';
import { Bot } from 'grammy';

const expired = 'Ссылка недействительна или устарела. Запросите новую в профиле Swarmhouse.';
const unavailable =
  'Не удалось получить ответ от Swarmhouse. Проверьте статус в профиле и попробуйте ещё раз.';

export function createBot(
  token: string,
  apiOrigin: string,
  secret: string,
  send: typeof fetch = fetch,
) {
  const bot = new Bot(token);
  async function post(
    command: 'confirm' | 'unlink',
    body: TelegramConfirmRequest | TelegramUnlinkRequest,
  ) {
    try {
      const response = await send(new URL('/api/internal/telegram/' + command, apiOrigin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bot-Internal-Secret': secret },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 204)
        return command === 'confirm' ? 'Аккаунт привязан.' : 'Аккаунт отвязан.';
      if (command === 'confirm' && response.status === 400) return expired;
    } catch {
      // Исход запроса может быть неизвестен при тайм-ауте.
    }
    return unavailable;
  }

  bot.command('start', async (ctx) => {
    if (ctx.chat.type !== 'private') {
      await ctx.reply('Откройте личный чат с ботом.');
      return;
    }
    if (!ctx.match) {
      await ctx.reply(
        'Откройте профиль Swarmhouse, нажмите «Привязать Telegram» и перейдите по ссылке.',
      );
      return;
    }
    const body = telegramConfirmSchema.safeParse({
      token: ctx.match,
      chatId: String(ctx.chat.id),
      username: ctx.from?.username ?? null,
    });
    await ctx.reply(body.success ? await post('confirm', body.data) : expired);
  });
  bot.command('unlink', async (ctx) => {
    await ctx.reply(
      ctx.chat.type === 'private'
        ? await post('unlink', { chatId: String(ctx.chat.id) })
        : 'Откройте личный чат с ботом.',
    );
  });
  bot.catch(() => console.error('Ошибка обработки команды Telegram.'));
  return bot;
}
