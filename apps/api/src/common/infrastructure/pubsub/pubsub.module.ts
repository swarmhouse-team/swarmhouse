import { Inject, Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env';
import { PubSubPort } from '../../application/pubsub.port';
import { PubSubError } from './pubsub.error';
import { RedisPubSub } from './redis-pubsub';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: PubSubPort,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): RedisPubSub => {
        const url = config.get('REDIS_URL', { infer: true });
        if (!url) throw new PubSubError('unavailable');
        return new RedisPubSub(
          url,
          config.get('PUBSUB_CHANNEL_PREFIX', { infer: true }) ?? 'swarmhouse:events:',
        );
      },
    },
  ],
  exports: [PubSubPort],
})
export class PubSubModule implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(@Inject(PubSubPort) private readonly pubsub: RedisPubSub) {}
  async onApplicationBootstrap(): Promise<void> {
    await this.pubsub.start();
  }
  async onModuleDestroy(): Promise<void> {
    await this.pubsub.stop();
  }
}
