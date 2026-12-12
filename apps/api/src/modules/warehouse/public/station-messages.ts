import { Command, Query } from '@nestjs/cqrs';

export interface StationSummary {
  readonly id: string;
  readonly name: string;
}

/** Caller must hold an open transaction until the task insert completes. */
export class GetStationsForTaskQuery extends Query<readonly StationSummary[]> {
  constructor(
    readonly warehouseId: string,
    readonly actorUserId: string,
    readonly stationIds: readonly string[],
  ) {
    super();
  }
}

/** The digest covers the sorted task IDs, including replacements with the same count. */
export class CountStationReferencesQuery extends Query<{ count: number; digest: string }> {
  constructor(
    readonly warehouseId: string,
    readonly stationId: string,
  ) {
    super();
  }
}

export class ReleaseStationReferencesCommand extends Command<readonly string[]> {
  constructor(
    readonly warehouseId: string,
    readonly stationId: string,
  ) {
    super();
  }
}
