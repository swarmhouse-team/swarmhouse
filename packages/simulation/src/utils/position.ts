import type { Position } from '../contracts';

export function getPositionKey(position: Position): string {
  return `${position.x},${position.y}`;
}

export function getPositionIndex(position: Position, width: number): number {
  return position.y * width + position.x;
}
