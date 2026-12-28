import { MAX_ZOOM, MIN_ZOOM } from '../lib/viewport';
import { warehouseMapStore } from './warehouse-map-store';

export interface WarehouseMapZoomApi {
  /** Текущий масштаб: 1 = 100%. */
  zoom: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Масштаб 100% и карта по центру холста. */
  center: () => void;
}

/**
 * API зума для внешних контролов (футер страницы). Работает только внутри `WarehouseMap`,
 * потому что стор создаётся в его `Provider`.
 */
export const useWarehouseMapZoom = (): WarehouseMapZoomApi => {
  const zoom = warehouseMapStore.useStore((s) => s.zoom);
  const zoomIn = warehouseMapStore.useStore((s) => s.zoomIn);
  const zoomOut = warehouseMapStore.useStore((s) => s.zoomOut);
  const center = warehouseMapStore.useStore((s) => s.center);

  return {
    zoom,
    canZoomIn: zoom < MAX_ZOOM,
    canZoomOut: zoom > MIN_ZOOM,
    zoomIn,
    zoomOut,
    center,
  };
};
