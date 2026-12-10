import { type WarehouseAccess } from '../../warehouse-access';
import { warehouseDetailsSchema, type WarehouseDetails } from '@robots/shared';

import type { CachePort } from '../../../../../cache/application/ports/cache.port';
import type { Transaction } from '../../../../../common/application/transaction';
import { readCache, writeCache } from '../../../../../common/application/read-cache';
import { WarehouseNotFoundError } from '../../errors/application.errors';
import type { WarehouseRepository } from '../../ports/repositories/warehouse.repository';
import { normalizeId } from '../../../domain/vo/id';
import { toWarehouseDetails } from '../warehouse-details';
import { WAREHOUSE_DETAILS_TTL_MS, warehouseDetailsCacheKey } from '../warehouse-cache.policy';

/**
 * Reads one warehouse's public metadata.
 * A cache hit can be stale until the entry expires: a read that loses the race with
 * invalidation may store the previous payload again. The memory cache is local to this process.
 * Map content is not read.
 */
export class GetWarehouse {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly transaction: Pick<Transaction, 'isActive'>,
    private readonly warehouses: WarehouseRepository,
    private readonly cache: CachePort,
  ) {}

  async execute(input: { actorUserId: string; warehouseId: string }): Promise<WarehouseDetails> {
    const warehouseId = normalizeId(input.warehouseId);
    await this.access.requireMember(warehouseId, input.actorUserId);
    if (this.transaction.isActive) return this.load(warehouseId);

    const key = warehouseDetailsCacheKey(warehouseId);
    const cached = await readCache(this.cache, key, warehouseDetailsSchema, (details) => {
      return details.warehouseId === warehouseId;
    });
    if (cached) {
      return cached;
    }

    const details = await this.load(warehouseId);
    await writeCache(this.cache, key, details, WAREHOUSE_DETAILS_TTL_MS);
    return details;
  }

  private async load(warehouseId: string): Promise<WarehouseDetails> {
    const record = await this.warehouses.findById(warehouseId);
    if (!record) {
      throw new WarehouseNotFoundError({ warehouseId });
    }
    return toWarehouseDetails(record);
  }
}
