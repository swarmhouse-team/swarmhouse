import { createBot } from './bot';

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.BOT_INTERNAL_SECRET;
  if (!token || !secret?.trim()) throw new Error('configuration');
  const api = new URL(process.env.BOT_API_URL || 'http://localhost:3001');
  if (
    !['http:', 'https:'].includes(api.protocol) ||
    api.username ||
    api.password ||
    api.pathname !== '/' ||
    api.search ||
    api.hash
  )
    throw new Error('configuration');
  const bot = createBot(token, api.origin, secret);
  const stop = () => {
    if (bot.isRunning()) void bot.stop();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await bot.start({ allowed_updates: ['message'] });
}

void main().catch(() => {
  console.error(
    'Не удалось запустить бота. Проверьте TELEGRAM_BOT_TOKEN, BOT_INTERNAL_SECRET, BOT_API_URL и соединение с Telegram.',
  );
  process.exitCode = 1;
});
