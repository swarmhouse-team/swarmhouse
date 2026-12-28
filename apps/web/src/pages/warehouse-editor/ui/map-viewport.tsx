import {
  WarehouseMap,
  WarehouseMapProvider,
  WarehouseMapSummary,
  WarehouseMapToolbar,
  WarehouseMapZoom,
} from '@/widgets/warehouse-map';
import type { Draft, Row, Station } from '../model/editor';
interface Props {
  map: Draft;
  row: Row | undefined;
  pick: ((s: Station) => void) | undefined;
}
export function MapViewport({ map, row, pick }: Props) {
  return (
    <WarehouseMapProvider map={map}>
      <div className="relative min-h-[520px] min-w-0 flex-1">
        <WarehouseMap
          map={map}
          onPickStation={pick}
          route={row?.path}
          highlightedStationIds={row ? [row.task.fromStationId, row.task.toStationId] : undefined}
        />
        <WarehouseMapToolbar />
        <WarehouseMapZoom />
        <WarehouseMapSummary map={map} />
      </div>
    </WarehouseMapProvider>
  );
}
