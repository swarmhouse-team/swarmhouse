import {
  telegramConfirmSchema,
  type TelegramConfirmRequest,
  type TelegramUnlinkRequest,
} from '@robots/shared';
import { Bot } from 'grammy';

const expired =
  '⌛ Эта ссылка больше не действует.\n\nЗапросите новую в профиле Swarmhouse — нажмите «Привязать Telegram».';
const unavailable =
  '📡 Swarmhouse пока не отвечает.\n\nПроверьте статус в профиле и попробуйте ещё раз.';
const privateChat =
  '💬 Давайте продолжим в личном чате с ботом. Там можно привязать или отвязать Telegram.';

export function createBot(
  token: string,
  apiOrigin: string,
  secret: string,
  send: typeof fetch = fetch,
) {
  const bot = new Bot(token);
  async function post(
    command: 'confirm' | 'unlink' | 'status',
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
      if (command === 'status') {
        if (response.status !== 200) return unavailable;
        const status = await response.json();
        if (!status || typeof status !== 'object' || !('linked' in status)) return unavailable;
        if (status?.linked === true)
          return '👋 С возвращением! Аккаунт уже привязан.\n\nЧтобы отключить этот чат, нажмите «Отвязать» в профиле Swarmhouse или отправьте /unlink.';
        if (status?.linked === false)
          return '👋 Добро пожаловать в Swarmhouse! Я помощник вашей складской диспетчерской.\n\n🔗 Чтобы связать этот чат с аккаунтом, откройте профиль Swarmhouse и нажмите «Привязать Telegram». Перейдите по ссылке и нажмите Start.';
        return unavailable;
      }
      if (response.status === 204)
        return command === 'confirm'
          ? '✅ Аккаунт привязан.\n\nТеперь этот чат связан с вашим профилем Swarmhouse. Проверить привязку — /start, отключить чат — /unlink.'
          : '🔓 Telegram отвязан от Swarmhouse.\n\nЧтобы подключить чат снова, нажмите «Привязать Telegram» в профиле.';
      if (command === 'confirm' && response.status === 400) return expired;
    } catch {
      // Исход запроса может быть неизвестен при тайм-ауте.
    }
    return unavailable;
  }

  bot.command('start', async (ctx) => {
    if (ctx.chat.type !== 'private') {
      await ctx.reply(privateChat);
      return;
    }
    if (!ctx.match) {
      await ctx.reply(await post('status', { chatId: String(ctx.chat.id) }));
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
        : privateChat,
    );
  });
  bot.catch(() => console.error('Ошибка обработки команды Telegram.'));
  return bot;
}
