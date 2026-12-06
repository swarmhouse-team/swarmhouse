import type { ListWarehousesResponse } from '@robots/shared';
import type { WarehouseRepository } from '../../ports/repositories/warehouse.repository';
import { parseWarehouseList, toWarehouseDetails } from '../warehouse-details';
export class ListWarehouses {
  constructor(private readonly warehouses: WarehouseRepository) {}
  async execute({ actorUserId }: { actorUserId: string }): Promise<ListWarehousesResponse> {
    const records = await this.warehouses.listForUser(actorUserId);
    return parseWarehouseList({ items: records.map(toWarehouseDetails), total: records.length });
  }
}
