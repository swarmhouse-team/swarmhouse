import { API_ERROR_CODES, type StationInUseParams } from '@robots/shared';
import { WarehouseApplicationError } from './warehouse-application.error';

export class StationInUseError extends WarehouseApplicationError {
  constructor(params: StationInUseParams) {
    const code = API_ERROR_CODES.STATION_IN_USE;
    const message = 'Station is referenced by tasks';
    super(code, message, undefined, undefined, {
      clientStatus: 409,
      clientDetails: [{ path: 'operation.stationId', code, message, params }],
    });
  }
}
