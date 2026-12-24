import { describe, expect, it } from 'vitest';

import { getPositionIndex, getPositionKey } from './position';

describe('getPositionKey', () => {
  it('should return a key for the origin', () => {
    expect(getPositionKey({ x: 0, y: 0 })).toBe('0,0');
  });

  it('should return a key for positive coordinates', () => {
    expect(getPositionKey({ x: 12, y: 34 })).toBe('12,34');
  });

  it('should support negative coordinates', () => {
    expect(getPositionKey({ x: -1, y: -2 })).toBe('-1,-2');
  });

  it('should distinguish positions with different coordinates', () => {
    expect(getPositionKey({ x: 1, y: 23 })).not.toBe(getPositionKey({ x: 12, y: 3 }));
  });

  it('should return the same key for equal positions', () => {
    expect(getPositionKey({ x: 2, y: 3 })).toBe(getPositionKey({ x: 2, y: 3 }));
  });
});

describe('getPositionIndex', () => {
  it('should return zero for the origin', () => {
    expect(getPositionIndex({ x: 0, y: 0 }, 5)).toBe(0);
  });

  it('should calculate an index in the first row', () => {
    expect(getPositionIndex({ x: 3, y: 0 }, 5)).toBe(3);
  });

  it('should calculate an index in the first column', () => {
    expect(getPositionIndex({ x: 0, y: 3 }, 5)).toBe(15);
  });

  it('should calculate an index inside a rectangular grid', () => {
    expect(getPositionIndex({ x: 2, y: 1 }, 5)).toBe(7);
  });

  it('should calculate the last index of a rectangular grid', () => {
    expect(getPositionIndex({ x: 4, y: 2 }, 5)).toBe(14);
  });

  it('should account for different grid widths', () => {
    const position = { x: 2, y: 3 };

    expect(getPositionIndex(position, 5)).toBe(17);
    expect(getPositionIndex(position, 10)).toBe(32);
  });

  it('should calculate consecutive indices across row boundaries', () => {
    expect(getPositionIndex({ x: 4, y: 0 }, 5)).toBe(4);
    expect(getPositionIndex({ x: 0, y: 1 }, 5)).toBe(5);
  });
});
