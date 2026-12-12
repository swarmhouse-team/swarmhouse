import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { type EditWarehouseMapOperation } from '@robots/shared';
import {
  CountStationReferencesQuery,
  ReleaseStationReferencesCommand,
} from '../public/station-messages';
import { StationInUseError } from './errors/station-in-use.error';

@Injectable()
export class StationReferences {
  constructor(
    private readonly queries: QueryBus,
    private readonly commands: CommandBus,
  ) {}
  async release(
    warehouseId: string,
    version: number,
    operation: Extract<EditWarehouseMapOperation, { type: 'removeStation' }>,
  ) {
    const stationId = operation.stationId.toLowerCase();
    const { count, digest } = await this.queries.execute(
      new CountStationReferencesQuery(warehouseId, stationId),
    );
    if (!count) return;
    const confirmationToken = createHash('sha256')
      .update(JSON.stringify([warehouseId, stationId, version, digest]))
      .digest('hex');
    if (!operation.confirm || operation.confirmationToken !== confirmationToken) {
      throw new StationInUseError({ stationId, count, confirmationToken });
    }
    await this.commands.execute(new ReleaseStationReferencesCommand(warehouseId, stationId));
  }
}
