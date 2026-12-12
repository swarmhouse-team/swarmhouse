import { describe, it, expect } from 'vitest';

import type { Grid } from '../contracts';

import { bfs } from './bfs';

function createGrid(overrides: Partial<Grid> = {}): Grid {
  return {
    width: 3,
    height: 3,
    obstacles: [],
    stations: [],
    ...overrides,
  };
}

describe('bfs', () => {
  // Basic traversal

  it('should visit the start position on a single-cell grid', () => {
    const grid = createGrid({
      width: 1,
      height: 1,
    });

    expect([...bfs(grid, { x: 0, y: 0 })]).toEqual([{ x: 0, y: 0 }]);
  });

  it('should visit cells in breadth-first order', () => {
    const grid = createGrid();

    expect([...bfs(grid, { x: 1, y: 1 })]).toEqual([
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
    const grid = createGrid({
      width: 5,
      height: 5,
    });

    const positions = [...bfs(grid, { x: 2, y: 2 })];

    const uniquePositions = new Set(positions.map(({ x, y }) => `${x},${y}`));

    expect(positions).toHaveLength(25);
    expect(uniquePositions.size).toBe(25);
  });

  // Static obstacles

  it('should not traverse through a wall', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 2 },
      ],
    });

    expect([...bfs(grid, { x: 0, y: 1 })]).toEqual([
      { x: 0, y: 1 },
      { x: 0, y: 0 },
      { x: 0, y: 2 },
    ]);
  });

  it('should not move diagonally between obstacles', () => {
    const grid = createGrid({
      width: 2,
      height: 2,
      obstacles: [
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ],
    });

    expect([...bfs(grid, { x: 0, y: 0 })]).toEqual([{ x: 0, y: 0 }]);
  });

  it('should traverse around an obstacle', () => {
    const grid = createGrid({
      obstacles: [{ x: 1, y: 1 }],
    });

    const positions = [...bfs(grid, { x: 0, y: 1 })];

    expect(positions).toHaveLength(8);
    expect(positions).toContainEqual({ x: 2, y: 1 });
    expect(positions).not.toContainEqual({ x: 1, y: 1 });
  });

  // Additional blocked positions

  it('should not traverse through blocked positions', () => {
    const grid = createGrid({
      width: 5,
      height: 1,
    });

    const positions = [...bfs(grid, { x: 0, y: 0 }, [{ x: 2, y: 0 }])];

    expect(positions).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
  });

  it('should allow traversal from a blocked start position', () => {
    const grid = createGrid({
      width: 3,
      height: 1,
    });

    const positions = [...bfs(grid, { x: 0, y: 0 }, [{ x: 0, y: 0 }])];

    expect(positions).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
  });

  // Invalid start positions

  it('should not start traversal from an obstacle', () => {
    const grid = createGrid({
      obstacles: [{ x: 1, y: 1 }],
    });

    expect([...bfs(grid, { x: 1, y: 1 })]).toEqual([]);
  });

  it.each([
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 3, y: 0 },
    { x: 0, y: 3 },
  ])('should reject a start position outside the grid: %j', (position) => {
    const grid = createGrid();

    expect([...bfs(grid, position)]).toEqual([]);
  });

  // Generator behavior

  it('should allow early termination of traversal', () => {
    const grid = createGrid();
    const generator = bfs(grid, { x: 1, y: 1 });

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

    const first = bfs(grid, { x: 0, y: 0 });
    const second = bfs(grid, { x: 2, y: 2 });

    expect(first.next().value).toEqual({ x: 0, y: 0 });
    expect(second.next().value).toEqual({ x: 2, y: 2 });

    expect(first.next().value).toEqual({ x: 1, y: 0 });
    expect(second.next().value).toEqual({ x: 2, y: 1 });
  });
});
