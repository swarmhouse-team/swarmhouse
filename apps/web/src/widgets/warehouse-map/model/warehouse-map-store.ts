import { createScopedStore } from '@/shared/lib/store';
import type { MovingMapObject, WarehouseMapBody, WarehouseMapCell } from '@robots/shared';
import { addMapObject, moveMapObject } from './map-draft';
import {
  centeredPosition,
  clampZoom,
  wheelZoom,
  zoomAtPoint,
  type Point,
  type Size,
} from '../lib/viewport';
import { EditorTool } from './types';

/** Множитель кнопок «+» и «−». */
export const BUTTON_ZOOM_STEP = 1.25;

/** Масштаб, с которым открывается карта и который возвращает «центрировать». */
export const DEFAULT_ZOOM = 1;

const ORIGIN: Point = { x: 0, y: 0 };

/**
 * Меняет масштаб, сохраняя точку `pointer` под курсором. Позицию не ограничивает:
 * холст без краёв, карту можно увести за экран.
 * Возвращает только поля, которые меняются, для `set`.
 */
const zoomTo = (
  state: Pick<WarehouseMapState, 'zoom' | 'position'>,
  rawZoom: number,
  pointer: Point,
): Pick<WarehouseMapState, 'zoom' | 'position'> => {
  const zoom = clampZoom(rawZoom);
  return { zoom, position: zoomAtPoint(state.position, state.zoom, zoom, pointer) };
};

export interface WarehouseMapState {
  draggingKind: MovingMapObject['kind'] | null;
  setDraggingKind: (kind: MovingMapObject['kind'] | null) => void;
  activeTool: EditorTool;
  /** Id выбранного объекта (станция или робот) либо null. */
  selectedId: string | null;
  map: WarehouseMapBody;
  isDirty: boolean;
  addObject: (kind: MovingMapObject['kind'], cell: WarehouseMapCell) => void;
  moveObject: (moving: MovingMapObject, cell: WarehouseMapCell) => void;
  /** Размер холста в пикселях. */
  view: Size;
  /** Текущий масштаб: 1 = 100%. Непрерывный, в пределах 25–300%. */
  zoom: number;
  /** Позиция начала координат карты на холсте, в пикселях. Без ограничений границами. */
  position: Point;
  setActiveTool: (tool: EditorTool) => void;
  select: (id: string | null) => void;
  setViewport: (view: Size) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Масштаб 100% и карта по центру холста. */
  center: () => void;
  /** Сдвиг карты в пикселях. */
  pan: (dx: number, dy: number) => void;
  /** Абсолютная позиция карты (например, после перетаскивания правой кнопкой). */
  setPosition: (position: Point) => void;
  /** Зум колесом мыши (ctrl+колесо, щипок) относительно курсора. `pointer` — координаты на холсте. */
  zoomAt: (pointer: Point, deltaY: number) => void;
}

export interface WarehouseMapStoreProps {
  map: WarehouseMapBody;
}

/** Состояние редактора карты склада: инструмент, выбор и вьюпорт. Свой экземпляр на каждую карту. */
export const warehouseMapStore = createScopedStore<WarehouseMapState>()(
  'warehouse-map',
  ({ map }: WarehouseMapStoreProps) =>
    (set) => {
      const emptyView: Size = { width: 0, height: 0 };

      return {
        draggingKind: null,
        setDraggingKind: (draggingKind) => set({ draggingKind }, false, 'setDraggingKind'),
        activeTool: EditorTool.ERASE,
        selectedId: null,
        map,
        isDirty: false,
        addObject: (kind, cell) =>
          set(
            (s) => {
              const next = addMapObject(s.map, kind, cell);
              return next === s.map ? s : { map: next, isDirty: true };
            },
            false,
            'addObject',
          ),
        moveObject: (moving, cell) =>
          set(
            (s) => {
              const next = moveMapObject(s.map, moving, cell);
              return next === s.map ? s : { map: next, isDirty: true };
            },
            false,
            'moveObject',
          ),
        view: emptyView,
        zoom: DEFAULT_ZOOM,
        position: ORIGIN,
        setActiveTool: (tool) => set({ activeTool: tool }, false, 'setActiveTool'),
        select: (id) => set({ selectedId: id }, false, 'select'),
        setViewport: (view) =>
          set(
            (s) => ({
              view,
              // Первый расчёт (холст был пустым) центрирует карту, дальше позиция сохраняется.
              position:
                s.view.width === 0 && s.view.height === 0
                  ? centeredPosition(s.map, view, s.zoom)
                  : s.position,
            }),
            false,
            'setViewport',
          ),
        zoomIn: () =>
          set(
            (s) =>
              zoomTo(s, s.zoom * BUTTON_ZOOM_STEP, {
                x: s.view.width / 2,
                y: s.view.height / 2,
              }),
            false,
            'zoomIn',
          ),
        zoomOut: () =>
          set(
            (s) =>
              zoomTo(s, s.zoom / BUTTON_ZOOM_STEP, {
                x: s.view.width / 2,
                y: s.view.height / 2,
              }),
            false,
            'zoomOut',
          ),
        center: () =>
          set(
            (s) => ({
              zoom: DEFAULT_ZOOM,
              position: centeredPosition(s.map, s.view, DEFAULT_ZOOM),
            }),
            false,
            'center',
          ),
        pan: (dx, dy) =>
          set(
            (s) => ({
              position: { x: s.position.x + dx, y: s.position.y + dy },
            }),
            false,
            'pan',
          ),
        setPosition: (position) => set({ position }, false, 'setPosition'),
        zoomAt: (pointer, deltaY) =>
          set((s) => zoomTo(s, wheelZoom(s.zoom, deltaY), pointer), false, 'zoomAt'),
      };
    },
);
