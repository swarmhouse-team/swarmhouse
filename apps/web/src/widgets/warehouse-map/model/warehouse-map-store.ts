import { createScopedStore } from '@/shared/lib/store';
import {
  centeredPosition,
  clampZoom,
  wheelZoom,
  zoomAtPoint,
  type Point,
  type Size,
} from '../lib/viewport';
import { EditorTool, SelectionType, type Selection } from './types';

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
  activeTool: EditorTool;
  /** Выбранный объект либо null. */
  selection: Selection | null;
  /** Размер карты в клетках. */
  world: Size;
  /** Размер холста в пикселях. */
  view: Size;
  /** Текущий масштаб: 1 = 100%. Непрерывный, в пределах 25–300%. */
  zoom: number;
  /** Позиция начала координат карты на холсте, в пикселях. Без ограничений границами. */
  position: Point;
  setActiveTool: (tool: EditorTool) => void;
  select: (type: SelectionType, id: string) => void;
  clearSelection: () => void;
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
        selection: null,
        world,
        view: emptyView,
        zoom: DEFAULT_ZOOM,
        position: ORIGIN,
        setActiveTool: (tool) => set({ activeTool: tool }, false, 'setActiveTool'),
        select: (type, id) => set({ selection: { type, id } }, false, 'select'),
        clearSelection: () => set({ selection: null }, false, 'clearSelection'),
        setViewport: (view) =>
          set(
            (s) => ({
              view,
              // Первый расчёт (холст был пустым) центрирует карту, дальше позиция сохраняется.
              position:
                s.view.width === 0 && s.view.height === 0
                  ? centeredPosition(s.world, view, s.zoom)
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
              position: centeredPosition(s.world, s.view, DEFAULT_ZOOM),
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
