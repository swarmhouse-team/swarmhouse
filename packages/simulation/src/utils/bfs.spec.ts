import { describe, it, expect, vi } from 'vitest';

import type { GridConfig, Position } from '../contracts';

import { bfs } from './bfs';

function createGrid(width = 3, height = 3): Pick<GridConfig, 'width' | 'height'> {
  return { width, height };
}

function alwaysPassable(): boolean {
  return true;
}

describe('bfs', () => {
  // Basic traversal

  it('should visit the start position on a single-cell grid', () => {
    const grid = createGrid(1, 1);

    expect([...bfs(grid, { x: 0, y: 0 }, alwaysPassable)]).toEqual([{ x: 0, y: 0 }]);
  });

  it('should visit cells in breadth-first order', () => {
    const grid = createGrid();

    expect([...bfs(grid, { x: 1, y: 1 }, alwaysPassable)]).toEqual([
      { x: 1, y: 1 },
      { x: 1, y: 0 },
      { x: 2, y: 1 },
      { x: 1, y: 2 },
      { x: 0, y: 1 },
      { x: 2, y: 0 },
      { x: 0, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ]);
  });

  it('should visit each reachable cell exactly once', () => {
    const grid = createGrid(5, 5);

    const positions = [...bfs(grid, { x: 2, y: 2 }, alwaysPassable)];

    const uniquePositions = new Set(positions.map(({ x, y }) => `${x},${y}`));

    expect(positions).toHaveLength(25);
    expect(uniquePositions.size).toBe(25);
  });

  // Passability

  it('should not traverse through a wall', () => {
    const grid = createGrid();

    const isPassable = (position: Position) => position.x !== 1;

    expect([...bfs(grid, { x: 0, y: 1 }, isPassable)]).toEqual([
      { x: 0, y: 1 },
      { x: 0, y: 0 },
      { x: 0, y: 2 },
    ]);
  });

  it('should not move diagonally between impassable cells', () => {
    const grid = createGrid(2, 2);

    const isPassable = (position: Position) => position.x === position.y;

    expect([...bfs(grid, { x: 0, y: 0 }, isPassable)]).toEqual([{ x: 0, y: 0 }]);
  });

  it('should traverse around an impassable cell', () => {
    const grid = createGrid();

    const isPassable = (position: Position) => !(position.x === 1 && position.y === 1);

    const positions = [...bfs(grid, { x: 0, y: 1 }, isPassable)];

    expect(positions).toHaveLength(8);
    expect(positions).toContainEqual({ x: 2, y: 1 });
    expect(positions).not.toContainEqual({ x: 1, y: 1 });
  });

  it('should stop at an impassable cell in a narrow corridor', () => {
    const grid = createGrid(5, 1);

    const isPassable = (position: Position) => position.x !== 2;

    expect([...bfs(grid, { x: 0, y: 0 }, isPassable)]).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
  });

  it('should support different passability rules for the same grid', () => {
    const grid = createGrid(3, 1);
    const start = { x: 0, y: 0 };

    const isPassable = (position: Position) => position.x !== 1;

    expect([...bfs(grid, start, alwaysPassable)]).toHaveLength(3);

    expect([...bfs(grid, start, isPassable)]).toEqual([{ x: 0, y: 0 }]);
  });

  // Invalid start positions

  it('should not start traversal from an impassable cell', () => {
    const grid = createGrid();

    const isPassable = (position: Position) => !(position.x === 1 && position.y === 1);

    expect([...bfs(grid, { x: 1, y: 1 }, isPassable)]).toEqual([]);
  });

  it.each([
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 3, y: 0 },
    { x: 0, y: 3 },
  ])('should reject a start position outside the grid: %j', (position) => {
    const grid = createGrid();
    const isPassable = vi.fn(alwaysPassable);

    expect([...bfs(grid, position, isPassable)]).toEqual([]);
    expect(isPassable).not.toHaveBeenCalled();
  });

  // Boundary checks

  it('should only check passability inside grid boundaries', () => {
    const grid = createGrid(2, 2);

    const isPassable = vi.fn((_position: Position) => true);

    const positions = [...bfs(grid, { x: 0, y: 0 }, isPassable)];

    expect(positions).toHaveLength(4);
    expect(isPassable).toHaveBeenCalled();

    for (const [position] of isPassable.mock.calls) {
      expect(position.x).toBeGreaterThanOrEqual(0);
      expect(position.x).toBeLessThan(grid.width);
      expect(position.y).toBeGreaterThanOrEqual(0);
      expect(position.y).toBeLessThan(grid.height);
    }
  });

  // Generator behavior

  it('should allow early termination of traversal', () => {
    const grid = createGrid();

    const generator = bfs(grid, { x: 1, y: 1 }, alwaysPassable);

    expect(generator.next()).toEqual({
      value: { x: 1, y: 1 },
      done: false,
    });

    expect(generator.next()).toEqual({
      value: { x: 1, y: 0 },
      done: false,
    });

    generator.return(undefined);

    expect(generator.next().done).toBe(true);
  });

  it('should keep separate traversals independent', () => {
    const grid = createGrid();

    const first = bfs(grid, { x: 0, y: 0 }, alwaysPassable);
    const second = bfs(grid, { x: 2, y: 2 }, alwaysPassable);

    expect(first.next().value).toEqual({ x: 0, y: 0 });
    expect(second.next().value).toEqual({ x: 2, y: 2 });

    expect(first.next().value).toEqual({ x: 1, y: 0 });
    expect(second.next().value).toEqual({ x: 2, y: 1 });
  });
});
