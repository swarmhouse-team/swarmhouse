import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import type { LoggerPort } from '../../../../../common/application/logger.port';

import type { SimulationExecution, SimulationRunnerPort } from '../../../application/ports';

import { parseSimulationExecutionStoppedEvent } from './simulation-execution-stopped.event';

const INITIAL_SUBSCRIBE_RETRY_DELAY_MS = 1_000;
const MAX_SUBSCRIBE_RETRY_DELAY_MS = 30_000;

type SubscriptionSession = {
  retryDelayMs: number;
};

type RedisSubscriberClient = {
  connect(): Promise<void>;
  disconnect(): void;
  subscribe(channel: string): Promise<unknown>;

  on(event: 'ready' | 'close', listener: () => void): unknown;

  on(event: 'message', listener: (channel: string, message: string) => void): unknown;

  on(event: 'error', listener: (error: Error) => void): unknown;

  removeListener(event: 'ready' | 'close', listener: () => void): unknown;

  removeListener(event: 'message', listener: (channel: string, message: string) => void): unknown;

  removeListener(event: 'error', listener: (error: Error) => void): unknown;
};

export class RedisSimulationExecutionEventsSubscriber implements OnModuleInit, OnModuleDestroy {
  private started = false;
  private closed = false;

  private subscriptionSession: SubscriptionSession | null = null;

  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly redis: RedisSubscriberClient | null,
    private readonly channel: string,
    private readonly runner: SimulationRunnerPort,
    private readonly logger: LoggerPort,
    private readonly ownerInstanceId: string,
  ) {}

  onModuleInit(): void {
    if (this.started || this.closed || this.redis === null) {
      return;
    }

    this.started = true;

    this.redis.on('ready', this.handleReady);
    this.redis.on('close', this.handleClose);
    this.redis.on('message', this.handleMessage);
    this.redis.on('error', this.handleError);

    void this.redis.connect().catch(() => {
      if (!this.closed) {
        this.logger.warn('simulation.subscriber.connect_failed');
      }
    });
  }

  private readonly handleReady = (): void => {
    if (this.closed || this.redis === null || this.subscriptionSession !== null) {
      return;
    }

    const session: SubscriptionSession = {
      retryDelayMs: INITIAL_SUBSCRIBE_RETRY_DELAY_MS,
    };

    this.subscriptionSession = session;

    void this.subscribe(session);
  };

  private readonly handleClose = (): void => {
    this.resetSubscription();
  };

  private isCurrentSession(session: SubscriptionSession): boolean {
    return !this.closed && this.subscriptionSession === session;
  }

  private async subscribe(session: SubscriptionSession): Promise<void> {
    if (this.redis === null || !this.isCurrentSession(session)) {
      return;
    }

    try {
      await this.redis.subscribe(this.channel);

      if (this.isCurrentSession(session)) {
        session.retryDelayMs = INITIAL_SUBSCRIBE_RETRY_DELAY_MS;
      }
    } catch {
      if (!this.isCurrentSession(session)) {
        return;
      }

      this.logger.warn('simulation.subscriber.subscribe_failed');

      this.scheduleRetry(session);
    }
  }

  private scheduleRetry(session: SubscriptionSession): void {
    if (!this.isCurrentSession(session) || this.retryTimer !== undefined) {
      return;
    }

    const delayMs = session.retryDelayMs;

    session.retryDelayMs = Math.min(delayMs * 2, MAX_SUBSCRIBE_RETRY_DELAY_MS);

    this.retryTimer = setTimeout(() => {
      if (!this.isCurrentSession(session)) {
        return;
      }

      this.retryTimer = undefined;

      void this.subscribe(session);
    }, delayMs);
  }

  private resetSubscription(): void {
    this.subscriptionSession = null;

    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);

      this.retryTimer = undefined;
    }
  }

  private readonly handleMessage = (channel: string, message: string): void => {
    if (this.closed || channel !== this.channel) {
      return;
    }

    const event = parseSimulationExecutionStoppedEvent(message);

    if (event === null) {
      this.logger.warn('simulation.subscriber.invalid_message');

      return;
    }

    if (event.ownerInstanceId !== this.ownerInstanceId) {
      return;
    }

    const execution: SimulationExecution = {
      warehouseId: event.warehouseId,
      id: event.id,
      executionId: event.executionId,
      ownerInstanceId: event.ownerInstanceId,
    };

    try {
      this.runner.stop(execution);
    } catch {
      this.logger.error('simulation.subscriber.runner_stop_failed', {
        warehouseId: execution.warehouseId,
        runId: execution.id,
        executionId: execution.executionId,
        ownerInstanceId: execution.ownerInstanceId,
      });
    }
  };

  private readonly handleError = (_error: Error): void => {
    if (!this.closed) {
      this.logger.warn('simulation.subscriber.connection_error');
    }
  };

  onModuleDestroy(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;

    this.resetSubscription();

    if (this.redis === null) {
      return;
    }

    this.redis.disconnect();

    this.redis.removeListener('ready', this.handleReady);
    this.redis.removeListener('close', this.handleClose);
    this.redis.removeListener('message', this.handleMessage);
    this.redis.removeListener('error', this.handleError);
  }
}
