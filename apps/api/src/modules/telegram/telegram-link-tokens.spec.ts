import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { TelegramLinkTokens } from './telegram-link-tokens';

it('передаёт в Redis хеш токена и срок действия в секундах', async () => {
  const redis = { eval: vi.fn().mockResolvedValue(null) };
  const tokens = new TelegramLinkTokens(redis);
  const token = await tokens.issue('user-1');
  const hash = createHash('sha256').update(token).digest('hex');

  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(redis.eval).toHaveBeenCalledWith(
    expect.any(String),
    2,
    'tg:link:user:user-1',
    'tg:link:' + hash,
    'user-1',
    hash,
    600,
    'tg:link:',
  );
});

it('возвращает пользователя при погашении и null при отсутствии записи', async () => {
  const redis = { eval: vi.fn().mockResolvedValueOnce('user-1').mockResolvedValueOnce(null) };
  const tokens = new TelegramLinkTokens(redis);
  expect(await tokens.consume('token')).toBe('user-1');
  expect(await tokens.consume('token')).toBeNull();
});
