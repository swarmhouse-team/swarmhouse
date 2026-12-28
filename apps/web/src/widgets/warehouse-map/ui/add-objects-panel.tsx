'use client';
import { cn } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useId, useRef } from 'react';
import Image from 'next/image';
import { MAP_ICON_PATHS } from '../model/use-map-icons';
import { NativeDragImage } from './native-drag-image';
import { getMapSummary } from '../model/map-summary';
import { nearestFreeCellToCenter, nextObjectName } from '../model/map-draft';
import { warehouseMapStore } from '../model/warehouse-map-store';

const cards = [
  { kind: 'obstacle', count: 'obstacles', icon: MAP_ICON_PATHS.rack },
  { kind: 'station', count: 'stations', icon: MAP_ICON_PATHS.station },
  { kind: 'robot', count: 'robots', icon: MAP_ICON_PATHS.robot },
] as const;

export function AddObjectsPanel() {
  const t = useTranslations('mapEditor');
  const panelId = useId();
  const dragImage = useRef<HTMLImageElement>(null);
  const store = warehouseMapStore.useStoreApi();
  const map = warehouseMapStore.useStore((s) => s.map);
  const dragging = warehouseMapStore.useStore((s) => s.draggingKind);
  const summary = getMapSummary(map);
  const full = summary.obstacles + summary.stations + summary.robots === map.width * map.height;

  return (
    <div className="space-y-4 p-4 text-sm">
      <NativeDragImage ref={dragImage} />
      <p className="text-muted-foreground">{t('panel.add.instructions')}</p>
      <div className="space-y-2">
        {cards.map(({ kind, count, icon }) => (
          <button
            type="button"
            key={kind}
            draggable
            aria-label={t(`tools.${kind}`)}
            aria-describedby={`${panelId}-${kind}-description ${panelId}-keyboard`}
            className={cn(
              'flex w-full cursor-grab items-center gap-3 rounded-xl border border-border p-3 text-left focus-visible:outline-ring active:cursor-grabbing',
              dragging === kind && 'border-dashed border-blue-600 bg-blue-50',
            )}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'copy';
              event.dataTransfer.setData('application/x-swarmhouse-map-object', kind);
              event.dataTransfer.setDragImage(dragImage.current!, 0, 0);
              store.getState().setDraggingKind(kind);
            }}
            onDragEnd={() => store.getState().setDraggingKind(null)}
            onClick={(event) => {
              if (event.detail !== 0) return;
              const state = store.getState();
              const cell = nearestFreeCellToCenter(state.map);
              if (cell) state.addObject(kind, cell);
            }}
          >
            <span
              aria-hidden="true"
              className="h-3 w-2 shrink-0 bg-[radial-gradient(var(--muted-foreground)_1px,transparent_1px)] bg-[length:4px_4px]"
            />
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted"
            >
              <Image
                src={`/map-icons/${icon}`}
                alt=""
                width={28}
                height={28}
                unoptimized
                draggable={false}
              />
            </span>
            <span className="flex-1">
              <span className="block font-semibold">{t(`tools.${kind}`)}</span>
              <span
                id={`${panelId}-${kind}-description`}
                className="block text-xs text-muted-foreground"
              >
                {kind === 'obstacle'
                  ? t('panel.add.obstacleDescription')
                  : t('panel.add.defaultName', { name: nextObjectName(map, kind) })}
              </span>
            </span>
            <span className="text-xs tabular-nums">{summary[count]}</span>
          </button>
        ))}
      </div>
      <p id={`${panelId}-keyboard`} className="text-xs text-muted-foreground">
        {t('panel.add.keyboard')}
      </p>
      {full && <p role="status">{t('panel.add.full')}</p>}
      <div className="space-y-1.5 rounded-lg bg-muted p-3 text-xs">
        <p className="font-semibold">{t('panel.add.legend')}</p>
        <p className="flex items-center gap-2">
          <span className="size-3 rounded-sm border-2 border-blue-600" />
          {t('panel.add.free')}
        </p>
        <p className="flex items-center gap-2">
          <span className="size-3 rounded-sm border-2 border-red-600" />
          {t('panel.add.invalid')}
        </p>
        <p className="flex items-center gap-2">
          <span className="size-3 rounded-sm border border-dashed border-zinc-500" />
          {t('panel.add.origin')}
        </p>
      </div>
    </div>
  );
}
