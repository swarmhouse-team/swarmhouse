import { SameRouteStationsError } from '../errors/route.errors';

interface Route {
  readonly fromStationId: string;
  readonly toStationId: string;
}

export class TaskRoute implements Route {
  private constructor(
    readonly fromStationId: string,
    readonly toStationId: string,
  ) {
    Object.freeze(this);
  }

  static create(source: string, destination: string): TaskRoute {
    const from = source.toLowerCase();
    const to = destination.toLowerCase();
    if (from === to) throw new SameRouteStationsError(from);
    return new TaskRoute(from, to);
  }

  matches(other: Route): boolean {
    return this.fromStationId === other.fromStationId && this.toStationId === other.toStationId;
  }
}
