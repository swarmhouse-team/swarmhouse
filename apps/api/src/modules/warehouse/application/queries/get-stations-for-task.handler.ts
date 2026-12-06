import { Inject } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { GetStationsForTaskQuery } from '../../public/station-messages';
import { WarehouseAccess } from '../warehouse-access';
import { WarehouseMapNotFoundError } from '../errors/application.errors';
import { restoreStoredWarehouseMap } from '../mapping/restore-stored-warehouse-map';
import type { WarehouseMapRepository } from '../ports/repositories/warehouse-map.repository';

export const STATION_MAP_READER = Symbol('STATION_MAP_READER');

@QueryHandler(GetStationsForTaskQuery)
export class GetStationsForTaskHandler implements IQueryHandler<GetStationsForTaskQuery> {
  constructor(
    private readonly access: WarehouseAccess,
    @Inject(STATION_MAP_READER) private readonly maps: WarehouseMapRepository,
  ) {}
  async execute({ warehouseId, actorUserId, stationIds }: GetStationsForTaskQuery) {
    await this.access.requireOwner(warehouseId, actorUserId);
    const record = await this.maps.findByWarehouseId(warehouseId, 'share');
    if (!record) throw new WarehouseMapNotFoundError({ warehouseId });
    const wanted = new Set(stationIds);
    return restoreStoredWarehouseMap(record.snapshot)
      .getStations()
      .filter((s) => wanted.has(s.id))
      .map((s) => ({ id: s.id, name: s.name.value }));
  }
}
