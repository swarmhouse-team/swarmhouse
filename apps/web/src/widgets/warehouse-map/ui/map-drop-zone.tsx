import { checkCellPlacement, type MovingMapObject, type CellPlacement } from '@robots/shared';
import { cn } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useState, type DragEvent } from 'react';
import { CELL, clientPointToCell, type Point } from '../lib/viewport';
import { MAP_ICON_PATHS } from '../model/use-map-icons';
import { warehouseMapStore } from '../model/warehouse-map-store';
import type { MapDragSource } from '../model/moving-object';

interface MapDropZoneProps {
  kind: MovingMapObject['kind'];
  moving: MapDragSource | null;
  onFinish: (result: CellPlacement) => void;
}

/** Одна область размещения для карточек панели и объектов карты. */
export function MapDropZone({ kind, moving, onFinish }: MapDropZoneProps) {
  const t = useTranslations('mapEditor.panel.add');
  const store = warehouseMapStore.useStoreApi();
  const map = warehouseMapStore.useStore((s) => s.map);
  const zoom = warehouseMapStore.useStore((s) => s.zoom);
  const position = warehouseMapStore.useStore((s) => s.position);
  const [pointer, setPointer] = useState<Point | null>(null);
  const localPoint = (event: DragEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const cellAt = (point: Point) => clientPointToCell(point, { left: 0, top: 0 }, position, zoom);
  const cell = pointer && cellAt(pointer);
  const valid = cell && checkCellPlacement(map, cell, moving?.object).valid;
  const size = CELL * zoom;
  const icon = MAP_ICON_PATHS[kind === 'obstacle' ? 'rack' : kind];
  return (
    <div
      role="region"
      aria-label={t('target')}
      className="absolute inset-0 overflow-hidden"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = moving ? 'move' : 'copy';
        setPointer(localPoint(event));
      }}
      onDragLeave={() => setPointer(null)}
      onDrop={(event) => {
        event.preventDefault();
        const state = store.getState();
        const target = cellAt(localPoint(event));
        const result = checkCellPlacement(state.map, target, moving?.object);
        if (result.valid) {
          if (moving) state.moveObject(moving.object, target);
          else state.addObject(kind, target);
        }
        onFinish(result);
      }}
    >
      {moving && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-sm border border-dashed border-zinc-500 bg-white/70"
          style={{
            left: position.x + moving.origin.x * size,
            top: position.y + moving.origin.y * size,
            width: size,
            height: size,
          }}
        />
      )}
      {cell && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute grid place-items-center rounded-sm border-2',
            valid ? 'border-blue-600 bg-blue-100/40' : 'border-red-600 bg-red-200/60',
          )}
          style={{
            left: position.x + cell.x * size,
            top: position.y + cell.y * size,
            width: size,
            height: size,
          }}
        >
          <span
            className="size-full opacity-55"
            style={
              valid
                ? { background: `url(/map-icons/${icon}) center / contain no-repeat` }
                : {
                    backgroundColor: '#dc2626',
                    mask: `url(/map-icons/${icon}) center / contain no-repeat`,
                  }
            }
          />
        </div>
      )}
    </div>
  );
}
