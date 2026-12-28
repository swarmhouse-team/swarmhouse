import { checkCellPlacement, type MovingMapObject } from '@robots/shared';
import { cn } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useState, type DragEvent } from 'react';
import { CELL, clientPointToCell, type Point } from '../lib/viewport';
import { MAP_ICON_PATHS } from '../model/use-map-icons';
import { warehouseMapStore } from '../model/warehouse-map-store';

/** Монтируется только во время перетаскивания карточки. Координаты отсчитываются от холста. */
export function AddObjectDropZone({ kind }: { kind: MovingMapObject['kind'] }) {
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
  const valid = cell && checkCellPlacement(map, cell).valid;
  const size = CELL * zoom;
  const icon = MAP_ICON_PATHS[kind === 'obstacle' ? 'rack' : kind];
  return (
    <div
      role="region"
      aria-label={t('target')}
      className="absolute inset-0 overflow-hidden"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setPointer(localPoint(event));
      }}
      onDragLeave={() => setPointer(null)}
      onDrop={(event) => {
        event.preventDefault();
        const state = store.getState();
        state.addObject(kind, cellAt(localPoint(event)));
        state.setDraggingKind(null);
      }}
    >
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
