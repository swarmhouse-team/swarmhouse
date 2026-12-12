import type { IdGenerator } from '../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../common/application/logger.port';

import { SimulationBusyError } from '../errors/simulation-busy.error';
import { SimulationStoreUnavailableError } from '../errors/simulation-store-unavailable.error';

import type { SimulationStateStore } from '../ports/simulation-state.store';

const LOCK_RETRY_DELAY_MS = 100;
const LOCK_WAIT_TIMEOUT_MS = 10_000;

export class SimulationLockService {
  constructor(
    private readonly store: SimulationStateStore,
    private readonly ids: IdGenerator,
    private readonly logger: LoggerPort,
  ) {}

  async withLock<T>(warehouseId: string, operation: (token: string) => Promise<T>): Promise<T> {
    const startedAt = performance.now();

    while (true) {
      if (performance.now() - startedAt >= LOCK_WAIT_TIMEOUT_MS) {
        throw new SimulationBusyError(warehouseId);
      }

      const token = this.ids.next();

      let acquired: boolean;

      try {
        acquired = await this.store.tryAcquire(warehouseId, token);
      } catch (error: unknown) {
        this.logger.warn('simulation.lock.acquire_failed', {
          warehouseId,
        });

        if (error instanceof SimulationStoreUnavailableError) {
          throw error;
        }

        throw new SimulationStoreUnavailableError(undefined, error);
      }

      if (acquired) {
        try {
          if (performance.now() - startedAt >= LOCK_WAIT_TIMEOUT_MS) {
            throw new SimulationBusyError(warehouseId);
          }

          return await operation(token);
        } finally {
          await this.release(warehouseId, token);
        }
      }

      const remainingMs = LOCK_WAIT_TIMEOUT_MS - (performance.now() - startedAt);

      if (remainingMs <= 0) {
        throw new SimulationBusyError(warehouseId);
      }

      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.min(LOCK_RETRY_DELAY_MS, remainingMs));
      });
    }
  }

  private async release(warehouseId: string, token: string): Promise<void> {
    try {
      const released = await this.store.release(warehouseId, token);

      if (!released) {
        this.logger.warn('simulation.lock.not_released', {
          warehouseId,
        });
      }
    } catch {
      this.logger.warn('simulation.lock.release_failed', {
        warehouseId,
      });
    }
  }
}
