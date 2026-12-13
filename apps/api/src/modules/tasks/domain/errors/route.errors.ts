import { DomainError } from '../../../../common/domain/domain.error';

export class SameRouteStationsError extends DomainError {
  constructor(stationId: string) {
    super('TASK_SAME_STATIONS', 'Stations must differ', { stationId });
  }
}
