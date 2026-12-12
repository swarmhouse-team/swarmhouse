'use client';
import { Fragment, memo } from 'react';
import type Konva from 'konva';
import { Circle, Image as MapImage, Layer, Rect, Stage, Text } from 'react-konva';
import type { WarehouseMapBody } from '@robots/shared';
import { cn } from '@robots/ui';
import { useElementSize, useInView } from '@/shared/lib/hooks';
import { CELL, clampPosition, fitScale, type Point, type Size } from '../lib/viewport';
import { useMapIcons } from '../model/use-map-icons';
import { COLOR, LABEL_FONT_SIZE, ROBOT_RADIUS, STATION_INSET } from './map-canvas/map-palette';

/** Коэффициент пикселей превью: снимок маленький, поэтому экономим память канваса. */
const PREVIEW_PIXEL_RATIO = 1;

const ORIGIN: Point = { x: 0, y: 0 };

/**
 * Konva создаёт канвас слоя с глобальным `Konva.pixelRatio`, поэтому коэффициент задаём
 * самому канвасу слоя: глобальное значение (и редактор) не меняются.
 * Функция стабильна: React вызывает ref только при монтировании и размонтировании.
 */
const applyPreviewPixelRatio = (layer: Konva.Layer | null) => {
  const canvas = layer?.getCanvas();
  if (canvas && canvas.getPixelRatio() !== PREVIEW_PIXEL_RATIO) {
    canvas.setPixelRatio(PREVIEW_PIXEL_RATIO);
  }
};

interface PreviewStageProps {
  map: WarehouseMapBody;
  width: number;
  height: number;
}

/** Stage с картой, вписанной в контейнер. Один слой, без обработчиков событий. */
const PreviewStage = memo(function PreviewStage(props: PreviewStageProps) {
  const { map, width, height } = props;
  const icons = useMapIcons();
  const view: Size = { width, height };
  const zoom = fitScale({ width: map.width * CELL, height: map.height * CELL }, view);
  // clampPosition принимает размер карты в клетках и сам центрирует карту, если она меньше холста.
  const position = clampPosition(ORIGIN, { width: map.width, height: map.height }, view, zoom);

  return (
    <Stage
      width={width}
      height={height}
      x={position.x}
      y={position.y}
      scaleX={zoom}
      scaleY={zoom}
      listening={false}
    >
      <Layer ref={applyPreviewPixelRatio} listening={false}>
        <Rect
          x={0}
          y={0}
          width={map.width * CELL}
          height={map.height * CELL}
          fill={COLOR.background}
          stroke={COLOR.border}
          strokeWidth={1}
          listening={false}
        />

        {map.obstacles.map((obstacle) =>
          icons.rack ? (
            <MapImage
              key={`obstacle-${obstacle.x}-${obstacle.y}`}
              image={icons.rack}
              x={obstacle.x * CELL}
              y={obstacle.y * CELL}
              width={CELL}
              height={CELL}
              listening={false}
            />
          ) : (
            <Rect
              key={`obstacle-${obstacle.x}-${obstacle.y}`}
              x={obstacle.x * CELL}
              y={obstacle.y * CELL}
              width={CELL}
              height={CELL}
              fill={COLOR.obstacle}
              listening={false}
            />
          ),
        )}

        {map.stations.map((station) => (
          <Fragment key={station.id}>
            {icons.station ? (
              <MapImage
                x={station.x * CELL}
                y={station.y * CELL}
                width={CELL}
                height={CELL}
                image={icons.station}
                listening={false}
              />
            ) : (
              <Rect
                x={station.x * CELL + STATION_INSET}
                y={station.y * CELL + STATION_INSET}
                width={CELL - STATION_INSET * 2}
                height={CELL - STATION_INSET * 2}
                cornerRadius={2}
                fill={COLOR.station}
                listening={false}
              />
            )}
            <Text
              x={station.x * CELL + CELL / 2 - CELL}
              y={station.y * CELL + CELL + 2}
              width={CELL * 2}
              text={station.name}
              fontSize={LABEL_FONT_SIZE}
              fill={COLOR.label}
              align="center"
              // Konva-проп, не текст для пользователя.
              // eslint-disable-next-line i18next/no-literal-string
              wrap="none"
              ellipsis
              listening={false}
            />
          </Fragment>
        ))}

        {map.robots.map((robot) => {
          const cx = robot.x * CELL + CELL / 2;
          const cy = robot.y * CELL + CELL / 2;
          return (
            <Fragment key={robot.id}>
              {icons.robot ? (
                <MapImage
                  x={cx - CELL / 2}
                  y={cy - CELL / 2}
                  width={CELL}
                  height={CELL}
                  image={icons.robot}
                  listening={false}
                />
              ) : (
                <Circle x={cx} y={cy} radius={ROBOT_RADIUS} fill={COLOR.robot} listening={false} />
              )}
              <Text
                x={cx - CELL}
                y={cy + ROBOT_RADIUS + 2}
                width={CELL * 2}
                text={robot.name}
                fontSize={LABEL_FONT_SIZE}
                fill={COLOR.label}
                align="center"
                // Konva-проп, не текст для пользователя.
                // eslint-disable-next-line i18next/no-literal-string
                wrap="none"
                ellipsis
                listening={false}
              />
            </Fragment>
          );
        })}
      </Layer>
    </Stage>
  );
});

export interface WarehouseMapPreviewProps {
  map: WarehouseMapBody;
  /** Размер превью задаёт родитель, например `h-[240px] w-[360px]`. */
  className?: string;
}

/**
 * Превью карты склада: вся карта вписана в контейнер, без зума, перетаскивания и выделения.
 * Konva рисует карту только после попадания превью в зону видимости; до этого остаётся
 * пустой контейнер того же размера. memo: перерисовка только при смене `map` или `className`.
 */
export const WarehouseMapPreview = memo(function WarehouseMapPreview(
  props: WarehouseMapPreviewProps,
) {
  const { map, className } = props;
  const [viewRef, inView] = useInView<HTMLDivElement>();
  const [slotRef, slotSize] = useElementSize<HTMLDivElement>();
  const ready = inView && slotSize.width > 0 && slotSize.height > 0;

  return (
    <div ref={viewRef} className={cn('relative overflow-hidden bg-[#F4F4F5]', className)}>
      <div ref={slotRef} className="absolute inset-0">
        {ready && <PreviewStage map={map} width={slotSize.width} height={slotSize.height} />}
      </div>
    </div>
  );
});
