'use client';
import { Text, VStack } from '@robots/ui';
import type { WarehouseMapBody } from '@robots/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type Konva from 'konva';
import { Stage } from 'react-konva';
import { useElementSize } from '@/shared/lib/hooks';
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

/**
 * Холст карты склада. Стор создаёт `WarehouseMapProvider` выше по дереву, поэтому тулбар,
 * сводка и зум лежат на странице и читают тот же стор.
 */
export const WarehouseMap = (props: WarehouseMapProps) => {
  const { map } = props;
  const t = useTranslations('mapEditor');

  const activeTool = warehouseMapStore.useStore((s) => s.activeTool);
  const selectedId = warehouseMapStore.useStore((s) => s.selectedId);
  const select = warehouseMapStore.useStore((s) => s.select);
  const world = warehouseMapStore.useStore((s) => s.world);
  const view = warehouseMapStore.useStore((s) => s.view);
  const zoom = warehouseMapStore.useStore((s) => s.zoom);
  const position = warehouseMapStore.useStore((s) => s.position);
  const setViewport = warehouseMapStore.useStore((s) => s.setViewport);
  const setPosition = warehouseMapStore.useStore((s) => s.setPosition);
  const zoomAt = warehouseMapStore.useStore((s) => s.zoomAt);
  const pan = warehouseMapStore.useStore((s) => s.pan);

  const [slotRef, slotSize] = useElementSize<HTMLDivElement>();
  const stageRef = useRef<Konva.Stage | null>(null);

  // Размер холста попадает в стор: от него зависят «карта целиком» и границы.
  useEffect(() => {
    setViewport(slotSize);
  }, [slotSize, setViewport]);

  return (
    <VStack className="absolute inset-0 overflow-hidden bg-[#F4F4F5] bg-[radial-gradient(#D4D4D8_1px,transparent_1px)] bg-[length:16px_16px]">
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
            onDragMove={(e) => setPosition(e.target.position())}
            onDragEnd={(e) => setPosition(e.target.position())}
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
                if (pointer) zoomAt(pointer, e.evt.deltaY);
                return;
              }
              // Прокрутка вверх (deltaY < 0) сдвигает карту вниз, поэтому знак инвертируется.
              pan(-e.evt.deltaX, -e.evt.deltaY);
            }}
            onClick={(e) => {
              if (e.target === e.target.getStage()) select(null);
            }}
          >
            <MapCanvas map={map} selectedId={selectedId} onSelect={select} />
          </Stage>
        )}
      </div>
      <div className="absolute top-4 right-4 rounded-[10px] border border-[#E4E4E7] bg-white px-3 py-2 shadow-[0_2px_8px_rgba(9,9,11,0.06)]">
        <Text as="span" className="text-[13px] text-[#3F3F46]">
          {t(`hints.${HINT_KEY[activeTool]}`)}
        </Text>
      </div>
    </VStack>
  );
};
