import type { Grid, Position } from '../contracts';

import { isInsideGrid, isObstacle } from './grid';

const offsets: readonly Position[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

function getPositionKey(position: Position): string {
  return `${position.x},${position.y}`;
}

export function* bfs(
  grid: Grid,
  startPosition: Position,
  blockedPositions: readonly Position[] = [],
): Generator<Position, void, unknown> {
  if (!isInsideGrid(startPosition, grid) || isObstacle(startPosition, grid)) {
    return;
  }

  const blockedKeys = new Set(blockedPositions.map(getPositionKey));
  const queue: Position[] = [startPosition];
  const visited = new Set<string>([getPositionKey(startPosition)]);

  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];

    yield current;

    for (const offset of offsets) {
      const nextPosition: Position = {
        x: current.x + offset.x,
        y: current.y + offset.y,
      };

      if (!isInsideGrid(nextPosition, grid)) {
        continue;
      }

      if (isObstacle(nextPosition, grid)) {
        continue;
      }

      const key = getPositionKey(nextPosition);

      if (visited.has(key) || blockedKeys.has(key)) {
        continue;
      }

      visited.add(key);
      queue.push(nextPosition);
    }
  }
}
