import type { ListWarehousesResponse, WarehouseListItem } from '@robots/shared';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import type { WarehouseRepository } from '../../ports/repositories/warehouse.repository';
import { parseWarehouseList, toWarehouseDetails } from '../warehouse-details';

const publicRole = {
  [WarehouseRole.OWNER]: 'owner',
  [WarehouseRole.OBSERVER]: 'observer',
} satisfies Record<WarehouseRole, WarehouseListItem['myRole']>;

export class ListWarehouses {
  constructor(private readonly warehouses: WarehouseRepository) {}
  async execute({ actorUserId }: { actorUserId: string }): Promise<ListWarehousesResponse> {
    const records = await this.warehouses.listForUser(actorUserId);
    const items = records.map((record) => ({
      ...toWarehouseDetails(record),
      myRole: publicRole[record.role],
    }));
    return parseWarehouseList({ items, total: items.length });
  }
}
