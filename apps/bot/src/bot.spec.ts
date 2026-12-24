import { expect, it, vi } from 'vitest';
import { createBot } from './bot';

const linkToken = 'A'.repeat(43);

async function command(text: string, send = vi.fn<typeof fetch>(), group = false) {
  const bot = createBot('123:test', 'http://api:3001', 'test-secret', send);
  bot.botInfo = {
    id: 123,
    is_bot: true,
    first_name: 'Swarm',
    username: 'swarm_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    supports_guest_queries: false,
    needs_inline_query_location: false,
    has_topics_enabled: false,
    allows_users_to_create_topics: false,
    has_topic_sidebar: false,
    can_manage_bots: false,
    supports_join_request_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  };
  const replies: string[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    if (method !== 'sendMessage' || !('text' in payload) || typeof payload.text !== 'string')
      throw new Error('Неожиданный вызов Telegram');
    replies.push(payload.text);
    return { ok: true, result: true } as never;
  });
  await bot.handleUpdate({
    update_id: 1,
    message: {
      message_id: 1,
      date: 1,
      chat: group
        ? { id: -10, type: 'group', title: 'Склад' }
        : { id: 12345, type: 'private', first_name: 'Слава' },
      from: { id: 12345, is_bot: false, first_name: 'Слава' },
      text,
      entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0]!.length }],
    },
  });
  return replies;
}

it('объясняет привязку без токена и не отправляет в API некорректный токен', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ linked: false }));
  expect((await command('/start', send))[0]).toContain('Привязать Telegram');
  send.mockClear();
  expect((await command('/start xyz', send))[0]).toContain('Запросите новую');
  expect(send).not.toHaveBeenCalled();
});

it('при повторном старте привязанного чата подсказывает, как отвязать аккаунт', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ linked: true }));
  expect((await command('/start', send))[0]).toContain('Аккаунт уже привязан.');
  const [url, options] = send.mock.calls[0]!;
  expect(String(url)).toBe('http://api:3001/api/internal/telegram/status');
  expect(JSON.parse(String(options?.body))).toEqual({ chatId: '12345' });
});

it('передаёт токен, идентификатор личного чата и сервисный секрет при подтверждении', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  expect(await command('/start ' + linkToken, send)).toEqual([
    expect.stringContaining('✅ Аккаунт привязан.'),
  ]);
  const [url, options] = send.mock.calls[0]!;
  expect(String(url)).toBe('http://api:3001/api/internal/telegram/confirm');
  expect(options?.headers).toMatchObject({ 'X-Bot-Internal-Secret': 'test-secret' });
  expect(JSON.parse(String(options?.body))).toEqual({
    token: linkToken,
    chatId: '12345',
    username: null,
  });
});

it('различает устаревшую ссылку и недоступность сервера', async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 400 }))
    .mockRejectedValueOnce(new Error());
  expect((await command('/start ' + linkToken, send))[0]).toContain('Запросите новую');
  expect((await command('/start ' + linkToken, send))[0]).toContain('Проверьте статус');
});

it('отвязывает только личный чат и не выполняет команды из группы', async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  await command('/unlink', send, true);
  await command('/start ' + linkToken, send, true);
  expect(send).not.toHaveBeenCalled();
  expect(await command('/unlink', send)).toEqual([
    expect.stringContaining('Telegram отвязан от Swarmhouse.'),
  ]);
  const [url, options] = send.mock.calls[0]!;
  expect(String(url)).toBe('http://api:3001/api/internal/telegram/unlink');
  expect(JSON.parse(String(options?.body))).toEqual({ chatId: '12345' });
});
