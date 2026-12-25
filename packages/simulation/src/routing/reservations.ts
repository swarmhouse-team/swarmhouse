import type { Position, RobotState } from '../contracts';
import { getPositionKey } from '../utils/position';
import type { RoutingRequest } from './types';

export type ReservationTable = {
  vertices: ReadonlySet<string>;
  edges: ReadonlySet<string>;
};

function getVertexKey(position: Position, tick: number): string {
  return `${position.x},${position.y},${tick}`;
}

function getEdgeKey(from: Position, to: Position, tick: number): string {
  return `${from.x},${from.y}:${to.x},${to.y}:${tick}`;
}
function getReservedRoute(request: RoutingRequest, robot: RobotState) {
  if (robot.status === 'fault' || robot.status === 'waiting') {
    return undefined;
  }

  return request.routes.find((route) => route.robotId === robot.id);
}

export function getStationaryGoalBlockers(
  request: RoutingRequest,
  goals: readonly Position[],
): ReadonlyMap<string, RobotState['id']> {
  const goalKeys = new Set(goals.map(getPositionKey));
  const blockers = new Map<string, RobotState['id']>();

  for (const robot of request.robots) {
    if (robot.id === request.robot.id) {
      continue;
    }

    const key = getPositionKey(robot.position);

    if (goalKeys.has(key) && getReservedRoute(request, robot) === undefined) {
      blockers.set(key, robot.id);
    }
  }

  return blockers;
}

export function getStationaryRobotPositions(request: RoutingRequest): readonly Position[] {
  return request.robots
    .filter(
      (robot) => robot.id !== request.robot.id && getReservedRoute(request, robot) === undefined,
    )
    .map((robot) => robot.position);
}
export function buildReservationTable(request: RoutingRequest): ReservationTable {
  const vertices = new Set<string>();
  const edges = new Set<string>();

  const endTick = request.currentTick + request.maxSearchTicks;

  for (const robot of request.robots) {
    if (robot.id === request.robot.id) {
      continue;
    }

    const route = getReservedRoute(request, robot);

    let position = robot.position;

    vertices.add(getVertexKey(position, request.currentTick));

    for (let tick = request.currentTick + 1; tick <= endTick; tick++) {
      const step = route?.steps.find((step) => step.tick === tick);

      const nextPosition = step?.position ?? position;

      vertices.add(getVertexKey(nextPosition, tick));

      if (position.x !== nextPosition.x || position.y !== nextPosition.y) {
        edges.add(getEdgeKey(position, nextPosition, tick));
      }

      position = nextPosition;
    }
  }

  return { vertices, edges };
}
export function isVertexReserved(
  table: ReservationTable,
  position: Position,
  tick: number,
): boolean {
  return table.vertices.has(getVertexKey(position, tick));
}

export function isEdgeConflict(
  table: ReservationTable,
  from: Position,
  to: Position,
  tick: number,
): boolean {
  return table.edges.has(getEdgeKey(to, from, tick));
}
