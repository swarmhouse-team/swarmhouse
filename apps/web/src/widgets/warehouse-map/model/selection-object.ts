import type { WarehouseMapBody } from '@robots/shared';
import { SelectionType, type Selection } from './types';

export const obstacleSelectionId = (x: number, y: number) => `${x},${y}`;

export type SelectedObject =
  | { type: SelectionType.OBSTACLE; x: number; y: number }
  | {
      type: SelectionType.STATION | SelectionType.ROBOT;
      id: string;
      name: string;
      x: number;
      y: number;
    };

export const getSelectedObject = (
  map: WarehouseMapBody,
  selection: Selection | null,
): SelectedObject | null => {
  if (!selection) return null;
  if (selection.type === SelectionType.OBSTACLE) {
    const [x, y] = selection.id.split(',').map(Number);
    return { type: SelectionType.OBSTACLE, x: x ?? 0, y: y ?? 0 };
  }
  const objects = selection.type === SelectionType.STATION ? map.stations : map.robots;
  const found = objects.find((object) => object.id === selection.id);
  return found ? { type: selection.type, ...found } : null;
};
