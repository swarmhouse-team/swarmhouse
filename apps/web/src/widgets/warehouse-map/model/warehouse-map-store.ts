import { createScopedStore } from '@/shared/lib/store';
import {
  CELL,
  clampPosition,
  clampZoom,
  fitScale,
  wheelZoom,
  zoomAtPoint,
  type Point,
  type Size,
} from '../lib/viewport';
import { EditorTool } from './types';

/** Множитель кнопок «+» и «−». */
export const BUTTON_ZOOM_STEP = 1.25;

const ORIGIN: Point = { x: 0, y: 0 };

/** Масштаб «карта целиком» для холста `view`. `world` — размер карты в клетках. */
const computeFitZoom = (world: Size, view: Size): number =>
  fitScale({ width: world.width * CELL, height: world.height * CELL }, view);

/**
 * Меняет масштаб, сохраняя точку `pointer` под курсором, и применяет границы.
 * Возвращает только поля, которые меняются, для `set`.
 */
const zoomTo = (
  state: Pick<WarehouseMapState, 'world' | 'view' | 'zoom' | 'position'>,
  rawZoom: number,
  pointer: Point,
): Pick<WarehouseMapState, 'zoom' | 'position'> => {
  const zoom = clampZoom(rawZoom);
  const moved = zoomAtPoint(state.position, state.zoom, zoom, pointer);
  return { zoom, position: clampPosition(moved, state.world, state.view, zoom) };
};

export interface WarehouseMapState {
  activeTool: EditorTool;
  /** Id выбранного объекта (станция или робот) либо null. */
  selectedId: string | null;
  /** Размер карты в клетках. */
  world: Size;
  /** Размер холста в пикселях. */
  view: Size;
  /** Масштаб «карта целиком» для текущего холста (для действия `fit`). */
  fitZoom: number;
  /** Текущий масштаб: 1 = 100%. */
  zoom: number;
  /** Позиция начала координат карты на холсте, в пикселях. */
  position: Point;
  setActiveTool: (tool: EditorTool) => void;
  select: (id: string | null) => void;
  setViewport: (view: Size) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Вписать карту целиком и центрировать. */
  fit: () => void;
  /** Сдвиг карты в пикселях с учётом границ. */
  pan: (dx: number, dy: number) => void;
  /** Абсолютная позиция карты (например, после перетаскивания Stage) с учётом границ. */
  setPosition: (position: Point) => void;
  /** Зум колесом мыши относительно курсора. `pointer` — координаты на холсте. */
  zoomAt: (pointer: Point, deltaY: number) => void;
}

export interface WarehouseMapStoreProps {
  /** Ширина карты в клетках. */
  width: number;
  /** Высота карты в клетках. */
  height: number;
}

/** Состояние редактора карты склада: инструмент, выбор и вьюпорт. Свой экземпляр на каждую карту. */
export const warehouseMapStore = createScopedStore<WarehouseMapState>()(
  'warehouse-map',
  ({ width, height }: WarehouseMapStoreProps) =>
    (set) => {
      const world: Size = { width, height };
      const emptyView: Size = { width: 0, height: 0 };

      return {
        activeTool: EditorTool.ERASE,
        selectedId: null,
        world,
        view: emptyView,
        fitZoom: 1,
        zoom: 1,
        position: ORIGIN,
        setActiveTool: (tool) => set({ activeTool: tool }, false, 'setActiveTool'),
        select: (id) => set({ selectedId: id }, false, 'select'),
        setViewport: (view) =>
          set(
            (s) => {
              const fitZoom = computeFitZoom(s.world, view);
              const zoom = clampZoom(s.zoom);
              return {
                view,
                fitZoom,
                zoom,
                position: clampPosition(s.position, s.world, view, zoom),
              };
            },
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
        fit: () =>
          set(
            (s) => {
              const zoom = clampZoom(s.fitZoom);
              return { zoom, position: clampPosition(ORIGIN, s.world, s.view, zoom) };
            },
            false,
            'fit',
          ),
        pan: (dx, dy) =>
          set(
            (s) => ({
              position: clampPosition(
                { x: s.position.x + dx, y: s.position.y + dy },
                s.world,
                s.view,
                s.zoom,
              ),
            }),
            false,
            'pan',
          ),
        setPosition: (position) =>
          set(
            (s) => ({ position: clampPosition(position, s.world, s.view, s.zoom) }),
            false,
            'setPosition',
          ),
        zoomAt: (pointer, deltaY) =>
          set((s) => zoomTo(s, wheelZoom(s.zoom, deltaY), pointer), false, 'zoomAt'),
      };
    },
);
