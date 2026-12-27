import { randomUUID, createHash } from 'node:crypto';
import Redis from 'ioredis';
import { expect, it } from 'vitest';

import { TelegramLinkTokens } from './telegram-link-tokens';

it.skipIf(!process.env.TEST_REDIS_URL)(
  'при одновременной выдаче и погашении принимает ровно один токен один раз',
  async () => {
    const redis = new Redis(process.env.TEST_REDIS_URL!);
    const user = randomUUID();
    const storage = new TelegramLinkTokens(redis);
    try {
      const first = await storage.issue(user);
      const candidates = await Promise.all([storage.issue(user), storage.issue(user)]);
      expect(await storage.consume(first)).toBeNull();
      expect(await storage.consume(randomUUID())).toBeNull();
      const reverse = 'tg:link:user:' + user;
      const hash = await redis.get(reverse);
      expect(candidates.map((token) => createHash('sha256').update(token).digest('hex'))).toContain(
        hash,
      );
      for (const key of [reverse, 'tg:link:' + hash]) {
        const ttl = await redis.ttl(key);
        expect(ttl).toBeGreaterThanOrEqual(599);
        expect(ttl).toBeLessThanOrEqual(600);
      }
      const results = await Promise.all(
        [...candidates, ...candidates].map((token) => storage.consume(token)),
      );
      expect(results.filter((result) => result === user)).toHaveLength(1);
      expect(await redis.exists(reverse)).toBe(0);
    } finally {
      redis.disconnect();
    }
  },
);
