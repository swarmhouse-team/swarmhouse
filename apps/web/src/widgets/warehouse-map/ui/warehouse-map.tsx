'use client';
import { Text, VStack } from '@robots/ui';
import { checkCellPlacement, type WarehouseMapBody, type CellPlacement } from '@robots/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import { Stage } from 'react-konva';
import { useElementSize } from '@/shared/lib/hooks';
import { useShallow } from '@/shared/lib/store';
import { EditorTool } from '../model/types';
import { warehouseMapStore } from '../model/warehouse-map-store';
import { MapCanvas } from './map-canvas/map-canvas';
import { MapDropZone } from './map-drop-zone';
import { NativeDragImage } from './native-drag-image';
import { clientPointToCell } from '../lib/viewport';
import { mapDragSourceAt, type MapDragSource } from '../model/moving-object';

const TOOL_KIND = {
  [EditorTool.SELECT]: 'select',
  [EditorTool.OBSTACLE]: 'obstacle',
  [EditorTool.STATION]: 'station',
  [EditorTool.ROBOT]: 'robot',
  [EditorTool.ERASE]: 'erase',
} as const;

/** Кнопки мыши по стандарту DOM: 0 — левая, 2 — правая. */
const BUTTON_LEFT = 0;
const BUTTON_RIGHT = 2;

export interface WarehouseMapProps {
  map: WarehouseMapBody;
}

/** Подсказка к активному инструменту. Подписана только на `activeTool`, не на движение карты. */
const ToolHint = () => {
  const t = useTranslations('mapEditor');
  const activeTool = warehouseMapStore.useStore((s) => s.activeTool);

  return (
    <div className="absolute top-4 right-4 rounded-lg border border-border bg-background px-3 py-2 shadow-sm">
      <Text as="span" size="sm" variant="subtle">
        {t(`hints.${TOOL_KIND[activeTool]}`)}
      </Text>
    </div>
  );
};

interface DragListeners {
  move: (event: MouseEvent) => void;
  up: () => void;
}

/**
 * Холст карты склада. Стор создаёт `WarehouseMapProvider` выше по дереву, поэтому тулбар,
 * сводка и зум лежат на странице и читают тот же стор.
 *
 * Управление: левая кнопка выделяет объекты и карту не двигает; правая кнопка тянет карту;
 * двухпальцевый свайп (wheel без ctrlKey) панорамирует; щипок (ctrlKey) зумит.
 *
 * Перетаскивание правой кнопкой слушает `window`, а не Stage: указатель может уйти на тулбар или
 * панель поверх холста, и drag не должен обрываться. Заканчивается он только при отпускании кнопки.
 */
export const WarehouseMap = (props: WarehouseMapProps) => {
  const { map } = props;

  // Одна подписка на все читаемые поля; действия берём из API стора без подписки.
  const { selectedId, view, zoom, position } = warehouseMapStore.useStore(
    useShallow((s) => ({
      selectedId: s.selectedId,
      view: s.view,
      zoom: s.zoom,
      position: s.position,
    })),
  );
  const store = warehouseMapStore.useStoreApi();
  const draggingKind = warehouseMapStore.useStore((s) => s.draggingKind);
  const t = useTranslations('mapEditor');
  const candidate = useRef<MapDragSource | null>(null);
  const [moving, setMoving] = useState<MapDragSource | null>(null);
  const [failure, setFailure] = useState<Extract<CellPlacement, { valid: false }> | null>(null);
  const dropKind = moving?.object.kind ?? draggingKind;
  useEffect(() => {
    if (!failure) return;
    const timeout = window.setTimeout(() => setFailure(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [failure]);

  const [slotRef, slotSize] = useElementSize<HTMLDivElement>();
  const stageRef = useRef<Konva.Stage | null>(null);
  const dragImage = useRef<HTMLImageElement>(null);
  // Последняя точка указателя во время перетаскивания правой кнопкой; null, когда перетаскивания нет.
  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  const dragListeners = useRef<DragListeners | null>(null);

  // Размер холста попадает в стор, там же первый раз центрируется карта.
  useEffect(() => {
    store.getState().setViewport(slotSize);
  }, [slotSize, store]);

  // При размонтировании снимаем слушатели, если перетаскивание не закончилось.
  useEffect(() => {
    return () => {
      const listeners = dragListeners.current;
      if (!listeners) return;
      window.removeEventListener('mousemove', listeners.move);
      window.removeEventListener('mouseup', listeners.up);
      dragListeners.current = null;
    };
  }, []);

  const stopDrag = () => {
    dragFrom.current = null;
    const listeners = dragListeners.current;
    if (!listeners) return;
    window.removeEventListener('mousemove', listeners.move);
    window.removeEventListener('mouseup', listeners.up);
    dragListeners.current = null;
  };

  const handleContextMenu = (e: Konva.KonvaEventObject<PointerEvent>) => {
    // Правая кнопка тянет карту, поэтому системное меню не нужно.
    e.evt.preventDefault();
  };

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== BUTTON_RIGHT) return;
    stopDrag();
    dragFrom.current = { x: e.evt.clientX, y: e.evt.clientY };

    const move = (event: MouseEvent) => {
      const from = dragFrom.current;
      if (!from) return;
      store.getState().pan(event.clientX - from.x, event.clientY - from.y);
      dragFrom.current = { x: event.clientX, y: event.clientY };
    };
    const up = () => stopDrag();

    dragListeners.current = { move, up };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <VStack className="absolute inset-0 overflow-hidden bg-muted bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[length:16px_16px]">
      <div
        ref={slotRef}
        className="absolute inset-0 overflow-hidden"
        onMouseDownCapture={(event) => {
          const element = event.currentTarget;
          const cell = clientPointToCell(
            { x: event.clientX, y: event.clientY },
            element.getBoundingClientRect(),
            position,
            zoom,
          );
          candidate.current = event.button === BUTTON_LEFT ? mapDragSourceAt(map, cell) : null;
          element.draggable = candidate.current !== null;
        }}
        onDragStart={(event) => {
          if (!candidate.current) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(
            'application/x-swarmhouse-map-object',
            candidate.current.object.kind,
          );
          event.dataTransfer.setDragImage(dragImage.current!, 0, 0);
          setFailure(null);
          setMoving(candidate.current);
        }}
        onDragEnd={(event) => {
          event.currentTarget.draggable = false;
          candidate.current = null;
          setMoving(null);
        }}
      >
        {view.width > 0 && view.height > 0 && (
          <Stage
            ref={stageRef}
            width={view.width}
            height={view.height}
            x={position.x}
            y={position.y}
            scaleX={zoom}
            scaleY={zoom}
            // Перетаскивание Konva выключено: левая кнопка только выделяет, правая тянет вручную.
            draggable={false}
            onContextMenu={handleContextMenu}
            onMouseDown={handleMouseDown}
            onWheel={(e) => {
              e.evt.preventDefault();
              // Щипок на трекпаде приходит с ctrlKey и зумит. Прокрутка двумя пальцами панорамирует.
              if (e.evt.ctrlKey) {
                const pointer = e.target.getStage()?.getPointerPosition();
                if (pointer) store.getState().zoomAt(pointer, e.evt.deltaY);
                return;
              }
              // Прокрутка вверх (deltaY < 0) сдвигает карту вниз, поэтому знак инвертируется.
              store.getState().pan(-e.evt.deltaX, -e.evt.deltaY);
            }}
            onClick={(e) => {
              if (e.evt.button !== BUTTON_LEFT) return;
              const state = store.getState();
              const kind = TOOL_KIND[state.activeTool];
              if (kind === 'select' || kind === 'erase') {
                if (e.target === e.target.getStage()) state.select(null);
                return;
              }
              if (!slotRef.current) return;
              const cell = clientPointToCell(
                { x: e.evt.clientX, y: e.evt.clientY },
                slotRef.current.getBoundingClientRect(),
                state.position,
                state.zoom,
              );
              const placement = checkCellPlacement(state.map, cell);
              setFailure(placement.valid ? null : placement);
              if (placement.valid) state.addObject(kind, cell);
            }}
          >
            <MapCanvas
              map={map}
              selectedId={selectedId}
              onSelect={(id) => {
                const state = store.getState();
                if (state.activeTool === EditorTool.SELECT || state.activeTool === EditorTool.ERASE)
                  state.select(id);
              }}
            />
          </Stage>
        )}
        {dropKind && (
          <MapDropZone
            kind={dropKind}
            moving={moving}
            onFinish={(result) => {
              setFailure(result.valid ? null : result);
              setMoving(null);
              store.getState().setDraggingKind(null);
            }}
          />
        )}
      </div>
      <ToolHint />
      <NativeDragImage ref={dragImage} />
      {failure && (
        <div
          role="alert"
          className="pointer-events-none absolute bottom-16 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-border bg-background px-3 py-2 text-sm shadow-sm"
        >
          {failure.reason === 'occupied'
            ? t('panel.add.occupiedReason', { object: t(`tools.${failure.occupant}`) })
            : t('panel.add.boundsReason')}
        </div>
      )}
    </VStack>
  );
};
