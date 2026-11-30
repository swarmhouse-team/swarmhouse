import { AsyncLocalStorage } from 'node:async_hooks';

import type { LoggerPort } from '../application/logger.port';
import { Transaction, type AfterCommitCallback } from '../application/transaction';

interface AfterCommitStep {
  failureEvent: string;
  callback: AfterCommitCallback;
}

interface TransactionScope<Client> {
  client: Client;
  callbacks: AfterCommitStep[];
  active: boolean;
  rollback?: { cause: unknown };
}

export abstract class AsyncLocalTransaction<Client> extends Transaction {
  private readonly storage = new AsyncLocalStorage<TransactionScope<Client>>();

  constructor(private readonly logger: LoggerPort) {
    super();
  }

  protected abstract begin<T>(work: (client: Client) => Promise<T>): Promise<T>;

  protected get current() {
    const scope = this.storage.getStore();
    if (scope && !scope.active) {
      throw new Error('Transaction context is closed');
    }
    return scope;
  }

  get isActive(): boolean {
    return this.storage.getStore()?.active ?? false;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    const current = this.current;
    if (current) {
      try {
        return await work();
      } catch (error) {
        current.rollback ??= { cause: error };
        throw error;
      }
    }

    const callbacks: AfterCommitStep[] = [];
    const result = await this.begin((client) => {
      const scope: TransactionScope<Client> = { client, callbacks, active: true };
      return this.storage.run(scope, async () => {
        try {
          const value = await work();
          if (scope.rollback) throw scope.rollback.cause;
          return value;
        } finally {
          // Async resources created by work can outlive the transaction.
          scope.active = false;
        }
      });
    });

    for (const { failureEvent, callback } of callbacks) {
      try {
        await callback();
      } catch (error) {
        this.logger.error(failureEvent, {
          errorClass: error instanceof Error && error.name ? error.name : 'UnknownError',
        });
      }
    }
    return result;
  }

  afterCommit(failureEvent: string, callback: AfterCommitCallback): void {
    const scope = this.current;
    if (!scope) throw new Error('afterCommit requires an active transaction');
    scope.callbacks.push({ failureEvent, callback });
  }
}
