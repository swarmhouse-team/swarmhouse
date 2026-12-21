import { Logger } from '@nestjs/common';
import Redis, { type RedisOptions } from 'ioredis';
import type { PubSubHandler } from '../../application/pubsub.port';
import { PubSubPort } from '../../application/pubsub.port';
import { PubSubError } from './pubsub.error';

const TIMEOUT = 2_000;
const PREFIX_DEFAULT = 'swarmhouse:events:';

export class RedisPubSub extends PubSubPort {
  private readonly logger = new Logger(RedisPubSub.name);
  private readonly handlers = new Map<string, Set<PubSubHandler>>();
  private ready = false;
  private stopped = false;
  private started = false;
  private readonly onMessage = (channel: string, message: string): void => {
    void this.dispatch(channel, message);
  };
  private readonly onError = (): void => {
    /* Keep Redis details out of logs. */
  };
  private readonly onSubscriberReady = (): void => {
    if (this.started && !this.stopped)
      void this.subscribeRedis([...this.handlers.keys()]).catch(() =>
        this.logger.warn('Subscription restore failed'),
      );
  };

  constructor(
    private readonly url: string,
    private readonly prefix = PREFIX_DEFAULT,
    private readonly publisher: Redis = new Redis(url, options()),
    private readonly subscriber: Redis = new Redis(url, options()),
  ) {
    super();
    this.publisher.on('error', this.onError);
    this.subscriber.on('error', this.onError);
    this.subscriber.on('message', this.onMessage);
    this.subscriber.on('ready', this.onSubscriberReady);
  }

  async start(): Promise<void> {
    if (!this.url) throw new PubSubError('unavailable');
    try {
      await Promise.all([this.publisher.connect(), this.subscriber.connect()]);
      const channels = [...this.handlers.keys()];
      if (channels.length) await this.subscribeRedis(channels);
      this.started = true;
      this.ready = true;
    } catch (error) {
      await this.stop();
      throw new PubSubError('unavailable', error);
    }
  }

  async publish(channel: string, data: unknown): Promise<void> {
    const name = this.channel(channel);
    if (!this.ready || this.stopped) throw new PubSubError('unavailable');
    let message: string | undefined;
    try {
      if (!isJsonValue(data)) throw new Error();
      message = JSON.stringify({ data });
    } catch {
      throw new PubSubError('invalid_data');
    }
    if (message === undefined) throw new PubSubError('invalid_data');
    try {
      await this.publisher.publish(name, message);
    } catch (error) {
      throw new PubSubError('command_failed', error);
    }
  }

  subscribe(channel: string, handler: PubSubHandler): () => void {
    const name = this.channel(channel);
    const set = this.handlers.get(name) ?? new Set<PubSubHandler>();
    set.add(handler);
    this.handlers.set(name, set);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      set.delete(handler);
      if (!set.size) {
        this.handlers.delete(name);
        if (this.ready && !this.stopped)
          void this.subscriber
            .unsubscribe(name)
            .catch(() => this.logger.warn('Unsubscribe failed'));
      }
    };
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.ready = false;
    this.started = false;
    this.publisher.off('error', this.onError);
    this.subscriber.off('error', this.onError);
    this.subscriber.off('message', this.onMessage);
    this.subscriber.off('ready', this.onSubscriberReady);
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }

  private channel(value: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new PubSubError('invalid_channel');
    return `${this.prefix}${value}`;
  }
  private async subscribeRedis(channels: string[]): Promise<void> {
    if (!channels.length) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.subscriber.subscribe(...channels),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  private async dispatch(channel: string, raw: string): Promise<void> {
    let data: unknown;
    try {
      const parsed = JSON.parse(raw) as { data?: unknown };
      if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) throw new Error();
      data = parsed.data;
    } catch {
      this.logger.warn('Invalid Pub/Sub message skipped');
      return;
    }
    for (const handler of [...(this.handlers.get(channel) ?? [])]) {
      try {
        await handler(data);
      } catch {
        this.logger.warn('Pub/Sub handler failed');
      }
    }
  }
}

function isJsonValue(value: unknown, seen = new WeakSet<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  let valid: boolean;
  try {
    if (Array.isArray(value)) valid = value.every((item) => isJsonValue(item, seen));
    else if (
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    )
      valid = false;
    else valid = Object.values(value).every((item) => isJsonValue(item, seen));
  } catch {
    valid = false;
  }
  seen.delete(value);
  return valid;
}

function options(): RedisOptions {
  return {
    lazyConnect: true,
    connectTimeout: TIMEOUT,
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => (times > 3 ? null : 200),
  };
}
