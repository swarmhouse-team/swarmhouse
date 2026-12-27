import { createHash, randomBytes } from 'node:crypto';

import type Redis from 'ioredis';

const TOKEN_PREFIX = 'tg:link:';
const USER_PREFIX = 'tg:link:user:';
const TTL_SECONDS = 600;

// Redis выполняет весь скрипт атомарно, в том числе при запросах с разных инстансов API.
const replaceToken = `
local previous = redis.call('GET', KEYS[1])
if previous then
  redis.call('DEL', ARGV[4] .. previous)
end
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
`;

const consumeToken = `
local user = redis.call('GETDEL', KEYS[1])
if user then
  local reverse = ARGV[1] .. user
  if redis.call('GET', reverse) == ARGV[2] then
    redis.call('DEL', reverse)
  end
end
return user
`;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class TelegramLinkTokens {
  constructor(private readonly redis: Pick<Redis, 'eval'>) {}

  async issue(userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const hash = hashToken(token);
    await this.redis.eval(
      replaceToken,
      2,
      USER_PREFIX + userId,
      TOKEN_PREFIX + hash,
      userId,
      hash,
      TTL_SECONDS,
      TOKEN_PREFIX,
    );
    return token;
  }

  async consume(token: string): Promise<string | null> {
    const hash = hashToken(token);
    const userId = await this.redis.eval(consumeToken, 1, TOKEN_PREFIX + hash, USER_PREFIX, hash);
    if (userId === null || typeof userId === 'string') return userId;
    throw new Error('Некорректный ответ Redis при подтверждении Telegram');
  }
}
