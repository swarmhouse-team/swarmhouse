'use client';
import { Text, VStack } from '@robots/ui';
import type { WarehouseMapBody } from '@robots/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type Konva from 'konva';
import { Stage } from 'react-konva';
import { useElementSize } from '@/shared/lib/hooks';
import { useShallow } from '@/shared/lib/store';
import { EditorTool } from '../model/types';
import { warehouseMapStore } from '../model/warehouse-map-store';
import { MapCanvas } from './map-canvas/map-canvas';

const HINT_KEY: Record<EditorTool, 'select' | 'obstacle' | 'station' | 'robot' | 'erase'> = {
  [EditorTool.SELECT]: 'select',
  [EditorTool.OBSTACLE]: 'obstacle',
  [EditorTool.STATION]: 'station',
  [EditorTool.ROBOT]: 'robot',
  [EditorTool.ERASE]: 'erase',
};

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
        {t(`hints.${HINT_KEY[activeTool]}`)}
      </Text>
    </div>
  );
};

/**
 * Холст карты склада. Стор создаёт `WarehouseMapProvider` выше по дереву, поэтому тулбар,
 * сводка и зум лежат на странице и читают тот же стор.
 *
 * Управление: левая кнопка выделяет объекты и карту не двигает; правая кнопка тянет карту;
 * двухпальцевый свайп (wheel без ctrlKey) панорамирует; щипок (ctrlKey) зумит.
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

  const [slotRef, slotSize] = useElementSize<HTMLDivElement>();
  const stageRef = useRef<Konva.Stage | null>(null);
  // Точка, с которой начато перетаскивание правой кнопкой; null, когда перетаскивания нет.
  const dragFrom = useRef<{ x: number; y: number } | null>(null);

  // Размер холста попадает в стор, там же первый раз центрируется карта.
  useEffect(() => {
    store.getState().setViewport(slotSize);
  }, [slotSize, store]);

  const handleContextMenu = (e: Konva.KonvaEventObject<PointerEvent>) => {
    // Правая кнопка тянет карту, поэтому системное меню не нужно.
    e.evt.preventDefault();
  };

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== BUTTON_RIGHT) return;
    dragFrom.current = { x: e.evt.clientX, y: e.evt.clientY };
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const from = dragFrom.current;
    if (!from) return;
    const dx = e.evt.clientX - from.x;
    const dy = e.evt.clientY - from.y;
    dragFrom.current = { x: e.evt.clientX, y: e.evt.clientY };
    store.getState().pan(dx, dy);
  };

  const stopDrag = () => {
    dragFrom.current = null;
  };

  return (
    <VStack className="absolute inset-0 overflow-hidden bg-muted bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[length:16px_16px]">
      <div ref={slotRef} className="absolute inset-0 overflow-hidden">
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
            onMouseMove={handleMouseMove}
            onMouseUp={stopDrag}
            onMouseLeave={stopDrag}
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
              // Выделение только по левой кнопке. Клик по пустому месту снимает выбор.
              if (e.evt.button !== BUTTON_LEFT) return;
              if (e.target === e.target.getStage()) store.getState().select(null);
            }}
          >
            <MapCanvas
              map={map}
              selectedId={selectedId}
              onSelect={(id) => store.getState().select(id)}
            />
          </Stage>
        )}
      </div>
      <ToolHint />
    </VStack>
  );
};
