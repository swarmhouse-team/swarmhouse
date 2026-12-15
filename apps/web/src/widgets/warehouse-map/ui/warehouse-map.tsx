'use client';
import { Text, VStack } from '@robots/ui';
import type { WarehouseMapBody } from '@robots/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type Konva from 'konva';
import { Stage } from 'react-konva';
import { useElementSize } from '@/shared/lib/hooks';
import { useShallow } from '@/shared/lib/store';
import { clampPosition } from '../lib/viewport';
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
 */
export const WarehouseMap = (props: WarehouseMapProps) => {
  const { map } = props;

  // Одна подписка на все читаемые поля; действия берём из API стора без подписки.
  const { selectedId, world, view, zoom, position } = warehouseMapStore.useStore(
    useShallow((s) => ({
      selectedId: s.selectedId,
      world: s.world,
      view: s.view,
      zoom: s.zoom,
      position: s.position,
    })),
  );
  const store = warehouseMapStore.useStoreApi();

  const [slotRef, slotSize] = useElementSize<HTMLDivElement>();
  const stageRef = useRef<Konva.Stage | null>(null);

  // Размер холста попадает в стор: от него зависят «карта целиком» и границы.
  useEffect(() => {
    store.getState().setViewport(slotSize);
  }, [slotSize, store]);

  // Drag по Stage обновляет позицию и во время движения, и в конце.
  const handleDrag = (e: Konva.KonvaEventObject<DragEvent>) => {
    store.getState().setPosition(e.target.position());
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
            draggable
            dragBoundFunc={(pos) => clampPosition(pos, world, view, zoom)}
            onDragMove={handleDrag}
            onDragEnd={handleDrag}
            onMouseDown={(e) => {
              // Перетаскивать карту можно только за пустое место: объекты не двигают карту.
              stageRef.current?.draggable(e.target === e.target.getStage());
            }}
            onMouseUp={() => stageRef.current?.draggable(true)}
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
