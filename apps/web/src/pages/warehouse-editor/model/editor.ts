import type {
  WarehouseMapBody as MapBody,
  CreateTaskRequest,
  WarehouseMapCell,
  Task,
} from '@robots/shared';
import { createScopedStore } from '@/shared/lib/store';

export type Station = MapBody['stations'][number];
export type RouteFields = Pick<CreateTaskRequest, 'fromStationId' | 'toStationId'>;
export type PlanTask = RouteFields & { key: string };
export type Field = keyof RouteFields;
export type Draft = MapBody & { plan: PlanTask[] };
export type SavedTask = { key: string; id: string };

interface State {
  draft: Draft;
  saved: SavedTask[];
  past: PlanTask[][];
  future: PlanTask[][];
  change: (plan: PlanTask[]) => void;
  undo: () => void;
  redo: () => void;
  checkpoint: (saved: SavedTask[]) => void;
}

export const editor = createScopedStore<State>()(
  'warehouse-editor',
  ({ initial, tasks }: { initial: MapBody; tasks: Task[] }) =>
    (set) => ({
      draft: {
        ...initial,
        plan: tasks.map(({ id, fromStationId, toStationId }) => ({
          key: id,
          fromStationId,
          toStationId,
        })),
      },
      saved: tasks.map(({ id }) => ({ key: id, id })),
      past: [],
      future: [],
      change: (plan) =>
        set((s) => ({ draft: { ...s.draft, plan }, past: [...s.past, s.draft.plan], future: [] })),
      undo: () =>
        set((s) => {
          const plan = s.past.at(-1);
          return plan
            ? {
                draft: { ...s.draft, plan },
                past: s.past.slice(0, -1),
                future: [s.draft.plan, ...s.future],
              }
            : s;
        }),
      redo: () =>
        set((s) => {
          const plan = s.future[0];
          return plan
            ? {
                draft: { ...s.draft, plan },
                past: [...s.past, s.draft.plan],
                future: s.future.slice(1),
              }
            : s;
        }),
      checkpoint: (saved) => set({ saved }),
    }),
);

export function changes(draft: Draft, saved: SavedTask[]) {
  const ids = new Set(draft.stations.map((s) => s.id));
  const existing = new Set(saved.map((s) => s.key));
  const wanted = new Set(draft.plan.map((s) => s.key));
  const add = draft.plan.filter(
    (t) => !existing.has(t.key) && ids.has(t.fromStationId) && ids.has(t.toStationId),
  );
  const remove = saved.filter((t) => !wanted.has(t.key));
  const dirty =
    draft.plan.length !== saved.length || draft.plan.some((task, i) => task.key !== saved[i]?.key);
  const order = draft.plan.map((task) => task.key);
  return { add, remove, dirty, order };
}
// Static shortest path. Robots can move, so only permanent obstacles block cells.
export function route(map: Draft, start: Station, end: Station) {
  const key = ({ x, y }: WarehouseMapCell) => y * map.width + x;
  const blocked = new Set(map.obstacles.map(key));
  const previous = new Map<number, WarehouseMapCell | null>([[key(start), null]]);
  const queue: WarehouseMapCell[] = [start];
  for (const cell of queue) {
    if (key(cell) === key(end)) {
      const path: WarehouseMapCell[] = [];
      for (let p: WarehouseMapCell | null | undefined = cell; p; p = previous.get(key(p)))
        path.push(p);
      return path.reverse();
    }
    const { x, y } = cell;
    for (const next of [
      { x: x + 1, y },
      { x: x - 1, y },
      { x, y: y + 1 },
      { x, y: y - 1 },
    ]) {
      if (
        next.x < 0 ||
        next.y < 0 ||
        next.x >= map.width ||
        next.y >= map.height ||
        blocked.has(key(next)) ||
        previous.has(key(next))
      )
        continue;
      previous.set(key(next), cell);
      queue.push(next);
    }
  }
  return [];
}
export function describePlan(draft: Draft) {
  const stations = new Map(draft.stations.map((s) => [s.id, s]));
  return draft.plan.map((task) => {
    const from = stations.get(task.fromStationId),
      to = stations.get(task.toStationId);
    return { task, from, to, path: from && to ? route(draft, from, to) : [] };
  });
}
export type Row = ReturnType<typeof describePlan>[number];
