import type { GridConfig, Position } from '../contracts';

import { isInsideGrid } from './grid';
import { getPositionKey } from './position';

const offsets: readonly Position[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function* bfs(
  grid: Pick<GridConfig, 'width' | 'height'>,
  startPosition: Position,
  isPassable: (position: Position) => boolean,
): Generator<Position, void, unknown> {
  if (!isInsideGrid(startPosition, grid) || !isPassable(startPosition)) {
    return;
  }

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

      const key = getPositionKey(nextPosition);

      if (visited.has(key) || !isPassable(nextPosition)) {
        continue;
      }

      visited.add(key);
      queue.push(nextPosition);
    }
  }
}
