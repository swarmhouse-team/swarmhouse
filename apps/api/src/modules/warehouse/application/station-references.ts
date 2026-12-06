import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  API_ERROR_CODES,
  type EditWarehouseMapOperation,
  type StationInUseParams,
} from '@robots/shared';
import {
  CountStationReferencesQuery,
  ReleaseStationReferencesCommand,
} from '../public/station-messages';
import { WarehouseApplicationError } from './errors/warehouse-application.error';

class StationInUseError extends WarehouseApplicationError {
  constructor(params: StationInUseParams) {
    const code = API_ERROR_CODES.STATION_IN_USE;
    const message = 'Station is referenced by tasks';
    super(code, message, undefined, undefined, {
      clientStatus: 409,
      clientDetails: [{ path: 'operation.stationId', code, message, params }],
    });
  }
}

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
