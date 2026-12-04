import { createScopedStore } from '@/shared/lib/store';
import { EditorTool } from './types';

export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const DEFAULT_ZOOM_INDEX = ZOOM_STEPS.indexOf(1);
const MAX_ZOOM_INDEX = ZOOM_STEPS.length - 1;

/** Ограничивает индекс шага допустимым диапазоном. */
export const clampZoomIndex = (index: number): number =>
  Math.min(MAX_ZOOM_INDEX, Math.max(0, index));

/**
 * Индекс максимального шага, при котором карточка `baseSize` помещается в `available` пикселей.
 * Если даже минимальный шаг не помещается, возвращает 0.
 */
export const getFitZoomIndex = (baseSize: number, available: number): number =>
  ZOOM_STEPS.reduce((best, step, i) => (step * baseSize <= available ? i : best), 0);

export interface WarehouseMapState {
  activeTool: EditorTool;
  zoomIndex: number;
  setActiveTool: (tool: EditorTool) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomFit: (availableWidth: number) => void;
}

export interface WarehouseMapStoreProps {
  /** Базовый размер карточки при 100%, нужен для вписывания. */
  baseSize: number;
}

/** Состояние редактора карты склада: активный инструмент и масштаб. Свой экземпляр на каждую карту. */
export const warehouseMapStore = createScopedStore<WarehouseMapState>()(
  'warehouse-map',
  ({ baseSize }: WarehouseMapStoreProps) =>
    (set) => ({
      activeTool: EditorTool.ERASE,
      zoomIndex: DEFAULT_ZOOM_INDEX,
      setActiveTool: (tool) => set({ activeTool: tool }, false, 'setActiveTool'),
      zoomIn: () => set((s) => ({ zoomIndex: clampZoomIndex(s.zoomIndex + 1) }), false, 'zoomIn'),
      zoomOut: () => set((s) => ({ zoomIndex: clampZoomIndex(s.zoomIndex - 1) }), false, 'zoomOut'),
      zoomFit: (availableWidth) =>
        set({ zoomIndex: getFitZoomIndex(baseSize, availableWidth) }, false, 'zoomFit'),
    }),
);
