import { describe, expect, it } from 'vitest';

import { SameRouteStationsError } from '../errors/route.errors';
import { TaskRoute } from './task-route';

const source = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const destination = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('TaskRoute', () => {
  it('stores station IDs in lowercase and is immutable', () => {
    const route = TaskRoute.create(source.toUpperCase(), destination.toUpperCase());

    expect(route).toMatchObject({ fromStationId: source, toStationId: destination });
    expect(Object.isFrozen(route)).toBe(true);
  });

  it('rejects the same station even when ID casing differs', () => {
    expect(() => TaskRoute.create(source, source.toUpperCase())).toThrow(SameRouteStationsError);
  });

  it('compares both stations in route order', () => {
    const route = TaskRoute.create(source, destination);

    expect(route.matches(TaskRoute.create(source, destination))).toBe(true);
    expect(route.matches(TaskRoute.create(destination, source))).toBe(false);
  });
});
