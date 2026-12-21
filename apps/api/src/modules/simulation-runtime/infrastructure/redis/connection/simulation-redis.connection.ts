import type { OnModuleDestroy } from '@nestjs/common';
import type Redis from 'ioredis';

import { SimulationStoreUnavailableError } from '../../../application/errors/simulation-store-unavailable.error';

export class SimulationRedisConnection implements OnModuleDestroy {
  private connecting: Promise<Redis> | null = null;
  private closed = false;

  constructor(private readonly redis: Redis | null) {}

  async getClient(): Promise<Redis> {
    if (this.closed) {
      throw new SimulationStoreUnavailableError('Simulation Redis connection is closed');
    }

    const redis = this.redis;

    if (redis === null) {
      throw new SimulationStoreUnavailableError('Simulation Redis is not configured');
    }

    if (this.connecting !== null) {
      return this.connecting;
    }

    if (redis.status === 'ready') {
      return redis;
    }

    if (redis.status !== 'wait' && redis.status !== 'end') {
      throw new SimulationStoreUnavailableError('Simulation Redis is not ready');
    }

    const connecting = this.connect(redis);

    this.connecting = connecting;

    try {
      return await connecting;
    } finally {
      if (this.connecting === connecting) {
        this.connecting = null;
      }
    }
  }

  private async connect(redis: Redis): Promise<Redis> {
    try {
      await redis.connect();
    } catch (error) {
      throw new SimulationStoreUnavailableError('Failed to connect to simulation Redis', error);
    }

    if (this.closed || redis.status !== 'ready') {
      throw new SimulationStoreUnavailableError('Simulation Redis is not ready');
    }

    return redis;
  }

  onModuleDestroy(): void {
    this.closed = true;

    this.redis?.disconnect();
  }
}
