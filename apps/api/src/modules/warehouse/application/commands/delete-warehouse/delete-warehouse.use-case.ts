import type { WarehouseAccess } from '../../warehouse-access';
import type { CachePort } from '../../../../../cache/application/ports/cache.port';
import type { LoggerPort } from '../../../../../common/application/logger.port';
import { invalidateWarehouseCache } from '../../cache/invalidate-warehouse-cache';

import {
  WarehouseNotFoundError,
  WarehouseSimulationActiveError,
} from '../../errors/application.errors';

import type { Transaction } from '../../../../../common/application/transaction';
import type { WarehouseRepository } from '../../ports/repositories/warehouse.repository';
import type { WarehouseMapRepository } from '../../ports/repositories/warehouse-map.repository';
import type { WarehouseNotifier } from '../../ports/system/warehouse-notifier';
import type { WarehouseLifecycleLock } from '../../ports/system/warehouse-lifecycle-lock';

import {
  executeStoreOperation,
  type SimulationLockService,
} from '../../../../simulation-runtime/application/services';

import type { SimulationRun } from '../../../../simulation-runtime/domain/simulation-run';

import type { DeleteWarehouseInput } from './delete-warehouse.types';

type SimulationStateReader = {
  get(warehouseId: string): Promise<Pick<SimulationRun, 'status'> | null>;
};

/** Deletes an idle warehouse and its maps in one protected transaction. */
export class DeleteWarehouse {
  constructor(
    private readonly access: Pick<WarehouseAccess, 'requireOwner'>,
    private readonly transaction: Transaction,
    private readonly warehouses: WarehouseRepository,
    private readonly maps: WarehouseMapRepository,
    private readonly cache: CachePort,
    private readonly logger: LoggerPort,
    private readonly notifier: WarehouseNotifier,
    private readonly simulationLock: Pick<SimulationLockService, 'withLock'>,
    private readonly warehouseLock: WarehouseLifecycleLock,
    private readonly simulationStore: SimulationStateReader,
  ) {}

  async execute(input: DeleteWarehouseInput): Promise<void> {
    const { warehouseId, actorUserId } = input;

    await this.access.requireOwner(warehouseId, actorUserId);

    return this.simulationLock.withLock(warehouseId, () =>
      this.warehouseLock.withLock(warehouseId, async () => {
        await this.access.requireOwner(warehouseId, actorUserId);

        const record = await this.warehouses.findById(warehouseId);

        if (!record) {
          throw new WarehouseNotFoundError({ warehouseId });
        }

        const current = await executeStoreOperation(
          this.logger,
          warehouseId,
          'delete',
          'read',
          () => this.simulationStore.get(warehouseId),
        );

        if (current !== null) {
          throw new WarehouseSimulationActiveError({ warehouseId });
        }

        await this.maps.deleteByWarehouseId(warehouseId);

        const deleted = await this.warehouses.delete(warehouseId);

        if (deleted.status === 'not_found') {
          throw new WarehouseNotFoundError({ warehouseId });
        }

        const storedWarehouseId = record.id;

        this.transaction.afterCommit('warehouse.cache.invalidate_failed', () =>
          invalidateWarehouseCache(this.cache, this.logger, [storedWarehouseId]),
        );

        this.transaction.afterCommit('warehouse.realtime.publish_failed', () =>
          this.notifier.warehouseDeleted({
            warehouseId: storedWarehouseId,
          }),
        );

        this.transaction.afterCommit('warehouse.log_failed', () =>
          this.logger.info('warehouse.deleted', {
            warehouseId: storedWarehouseId,
          }),
        );
      }),
    );
  }
}
