interface Route {
  readonly fromStationId: string;
  readonly toStationId: string;
}

export class TaskRoute implements Route {
  private constructor(
    readonly fromStationId: string,
    readonly toStationId: string,
  ) {}
  static between(source: string, destination: string): TaskRoute | null {
    const from = source.toLowerCase(),
      to = destination.toLowerCase();
    return from === to ? null : new TaskRoute(from, to);
  }
  matches(other: Route): boolean {
    return this.fromStationId === other.fromStationId && this.toStationId === other.toStationId;
  }
}
