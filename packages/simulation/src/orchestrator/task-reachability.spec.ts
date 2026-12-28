// These tests construct prepared states/service-cell graphs directly, not physical input maps.
// Station positions are metadata here; createSimulation tests cover physical geometry.
import { describe, it, expect } from 'vitest';

import type { Grid, Station } from '../contracts';

import { getDeliverablePickupCells } from './task-reachability';

function createGrid(overrides: Partial<Grid> = {}): Grid {
  return {
    width: 7,
    height: 5,
    obstacles: [],
    stations: [],
    ...overrides,
  };
}

function createDividedGrid(): Grid {
  return createGrid({
    obstacles: Array.from({ length: 5 }, (_, y) => ({
      x: 3,
      y,
    })),
  });
}

describe('getDeliverablePickupCells', () => {
  it('should return all pickup cells when delivery is reachable from all of them', () => {
    const grid = createGrid({
      obstacles: [
        { x: 1, y: 2 },
        { x: 5, y: 2 },
      ],
    });

    const pickup: Station = {
      id: 'pickup',
      position: { x: 1, y: 0 },
      serviceCells: [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
        { x: 1, y: 3 },
        { x: 0, y: 2 },
      ],
    };

    const delivery: Station = {
      id: 'delivery',
      position: { x: 5, y: 0 },
      serviceCells: [
        { x: 5, y: 1 },
        { x: 6, y: 2 },
        { x: 5, y: 3 },
        { x: 4, y: 2 },
      ],
    };

    expect(getDeliverablePickupCells(grid, pickup, delivery)).toEqual(pickup.serviceCells);
  });

  it('should return no pickup cells when delivery is unreachable', () => {
    const dividedGrid = createDividedGrid();

    const grid = {
      ...dividedGrid,
      obstacles: [...dividedGrid.obstacles, { x: 1, y: 2 }, { x: 5, y: 2 }],
    };

    const pickup: Station = {
      id: 'pickup',
      position: { x: 1, y: 0 },
      serviceCells: [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
        { x: 1, y: 3 },
        { x: 0, y: 2 },
      ],
    };

    const delivery: Station = {
      id: 'delivery',
      position: { x: 5, y: 0 },
      serviceCells: [
        { x: 5, y: 1 },
        { x: 6, y: 2 },
        { x: 5, y: 3 },
        { x: 4, y: 2 },
      ],
    };

    expect(getDeliverablePickupCells(grid, pickup, delivery)).toEqual([]);
  });

  it('should exclude pickup cells disconnected from delivery', () => {
    const dividedGrid = createDividedGrid();

    const grid = {
      ...dividedGrid,
      obstacles: [...dividedGrid.obstacles, { x: 5, y: 2 }],
    };

    const pickup: Station = {
      id: 'pickup',
      position: { x: 2, y: 1 },
      serviceCells: [
        { x: 2, y: 2 },
        { x: 4, y: 2 },
      ],
    };

    const delivery: Station = {
      id: 'delivery',
      position: { x: 5, y: 0 },
      serviceCells: [
        { x: 5, y: 1 },
        { x: 6, y: 2 },
        { x: 5, y: 3 },
        { x: 4, y: 2 },
      ],
    };

    expect(getDeliverablePickupCells(grid, pickup, delivery)).toEqual([{ x: 4, y: 2 }]);
  });

  it('should accept pickup cells if at least one delivery cell is reachable', () => {
    const dividedGrid = createDividedGrid();

    const grid = {
      ...dividedGrid,
      obstacles: [...dividedGrid.obstacles, { x: 1, y: 1 }],
    };

    const pickup: Station = {
      id: 'pickup',
      position: { x: 1, y: 1 },
      serviceCells: [
        { x: 1, y: 0 },
        { x: 2, y: 1 },
        { x: 1, y: 2 },
        { x: 0, y: 1 },
      ],
    };

    const delivery: Station = {
      id: 'delivery',
      position: { x: 2, y: 2 },
      serviceCells: [
        { x: 2, y: 3 },
        { x: 4, y: 3 },
      ],
    };

    expect(getDeliverablePickupCells(grid, pickup, delivery)).toEqual(pickup.serviceCells);
  });

  it('should support stations with service cells in multiple connected areas', () => {
    const grid = createDividedGrid();

    const pickup: Station = {
      id: 'pickup',
      position: { x: 2, y: 0 },
      serviceCells: [
        { x: 2, y: 1 },
        { x: 4, y: 1 },
      ],
    };

    const delivery: Station = {
      id: 'delivery',
      position: { x: 2, y: 2 },
      serviceCells: [
        { x: 2, y: 3 },
        { x: 4, y: 3 },
      ],
    };

    expect(getDeliverablePickupCells(grid, pickup, delivery)).toEqual(pickup.serviceCells);
  });

  it('should not mutate the grid or stations', () => {
    const grid = createDividedGrid();

    const pickup: Station = {
      id: 'pickup',
      position: { x: 2, y: 0 },
      serviceCells: [
        { x: 2, y: 1 },
        { x: 4, y: 1 },
      ],
    };

    const delivery: Station = {
      id: 'delivery',
      position: { x: 2, y: 2 },
      serviceCells: [
        { x: 2, y: 3 },
        { x: 4, y: 3 },
      ],
    };

    const originalGrid = structuredClone(grid);
    const originalPickup = structuredClone(pickup);
    const originalDelivery = structuredClone(delivery);

    getDeliverablePickupCells(grid, pickup, delivery);

    expect(grid).toEqual(originalGrid);
    expect(pickup).toEqual(originalPickup);
    expect(delivery).toEqual(originalDelivery);
  });
});
