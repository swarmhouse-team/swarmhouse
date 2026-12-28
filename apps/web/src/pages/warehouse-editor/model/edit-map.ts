import type { WarehouseMapBody } from '@robots/shared';
import { SelectionType, type Selection } from '@/widgets/warehouse-map';

export const removeObject = (map: WarehouseMapBody, selection: Selection): WarehouseMapBody => {
  if (selection.type === SelectionType.OBSTACLE) {
    const [x, y] = selection.id.split(',').map(Number);
    return { ...map, obstacles: map.obstacles.filter((o) => o.x !== x || o.y !== y) };
  }
  if (selection.type === SelectionType.STATION) {
    return { ...map, stations: map.stations.filter((s) => s.id !== selection.id) };
  }
  return { ...map, robots: map.robots.filter((r) => r.id !== selection.id) };
};

export const renameObject = (
  map: WarehouseMapBody,
  selection: Selection,
  name: string,
): WarehouseMapBody => {
  if (selection.type === SelectionType.STATION) {
    return {
      ...map,
      stations: map.stations.map((s) => (s.id === selection.id ? { ...s, name } : s)),
    };
  }
  if (selection.type === SelectionType.ROBOT) {
    return { ...map, robots: map.robots.map((r) => (r.id === selection.id ? { ...r, name } : r)) };
  }
  return map;
};

const contentKey = (map: WarehouseMapBody) =>
  JSON.stringify([map.obstacles, map.robots, map.stations]);

export const isMapChanged = (saved: WarehouseMapBody, current: WarehouseMapBody) =>
  contentKey(saved) !== contentKey(current);
