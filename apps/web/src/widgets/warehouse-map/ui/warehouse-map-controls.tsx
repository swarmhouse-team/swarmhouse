'use client';
import type { WarehouseMapBody } from '@robots/shared';
import { getMapSummary } from '../model/map-summary';
import { useWarehouseMapZoom } from '../model/use-warehouse-map-zoom';
import { warehouseMapStore } from '../model/warehouse-map-store';
import { EditorSummary, EditorZoom } from './editor-overlays/editor-overlays';
import { EditorToolbar } from './editor-toolbar/editor-toolbar';

/** Тулбар инструментов. Читает и меняет активный инструмент из стора, нужен `WarehouseMapProvider`. */
export const WarehouseMapToolbar = () => {
  const activeTool = warehouseMapStore.useStore((s) => s.activeTool);
  const setActiveTool = warehouseMapStore.useStore((s) => s.setActiveTool);

  return (
    <EditorToolbar
      value={activeTool}
      onChange={setActiveTool}
      className="z-9 absolute top-4 left-4"
    />
  );
};

export interface WarehouseMapSummaryProps {
  map: WarehouseMapBody;
}

/** Сводка по карте: размер и количество объектов. Не зависит от стора. */
export const WarehouseMapSummary = (props: WarehouseMapSummaryProps) => {
  const { map } = props;

  return <EditorSummary summary={getMapSummary(map)} />;
};

/** Контрол зума («−», процент, «+», «центрировать»). Работает через API стора, нужен `WarehouseMapProvider`. */
export const WarehouseMapZoom = () => {
  const zoomApi = useWarehouseMapZoom();

  return (
    <EditorZoom
      zoom={zoomApi.zoom}
      canZoomOut={zoomApi.canZoomOut}
      canZoomIn={zoomApi.canZoomIn}
      onZoomOut={zoomApi.zoomOut}
      onZoomIn={zoomApi.zoomIn}
      onCenter={zoomApi.center}
    />
  );
};
