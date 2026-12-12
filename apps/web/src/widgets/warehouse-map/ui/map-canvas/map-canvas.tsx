'use client';
import { Fragment, memo, useMemo } from 'react';
import { Circle, Image as MapImage, Layer, Line, Rect, Text } from 'react-konva';
import type { WarehouseMapBody } from '@robots/shared';
import { CELL } from '../../lib/viewport';
import { useMapIcons } from '../../model/use-map-icons';

import { COLOR, LABEL_FONT_SIZE, ROBOT_RADIUS, STATION_INSET } from './map-palette';

const ARM = 4;

interface MapCanvasProps {
  map: WarehouseMapBody;
  /** Id выбранной станции или робота. */
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Сетка «+» в центре каждой клетки. Строится по размеру карты, а не по константе. */
const buildGrid = (width: number, height: number) => {
  const lines = [];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const cx = col * CELL + CELL / 2;
      const cy = row * CELL + CELL / 2;
      lines.push(
        <Line
          key={`h-${row}-${col}`}
          points={[cx - ARM, cy, cx + ARM, cy]}
          stroke={COLOR.grid}
          strokeWidth={1}
          listening={false}
        />,
        <Line
          key={`v-${row}-${col}`}
          points={[cx, cy - ARM, cx, cy + ARM]}
          stroke={COLOR.grid}
          strokeWidth={1}
          listening={false}
        />,
      );
    }
  }
  return lines;
};

/**
 * Содержимое Stage в логических пикселях (1 клетка = CELL). Масштаб и позицию задаёт Stage,
 * поэтому здесь нет ни zoom, ни position.
 *
 * Три слоя: сетка (не принимает событий), объекты (препятствия, станции и рамка выделения),
 * роботы (поверх объектов, чтобы их перерисовка не трогала объекты).
 *
 * memo: перерисовка только при смене карты или выделения.
 */
export const MapCanvas = memo(function MapCanvas(props: MapCanvasProps) {
  const { map, selectedId, onSelect } = props;
  const grid = useMemo(() => buildGrid(map.width, map.height), [map.width, map.height]);
  const icons = useMapIcons();

  const selected = [...map.stations, ...map.robots].find((item) => item.id === selectedId);

  return (
    <>
      <Layer listening={false}>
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
        {grid}
      </Layer>

      <Layer>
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
                onClick={() => onSelect(station.id)}
              />
            ) : (
              <Rect
                x={station.x * CELL + STATION_INSET}
                y={station.y * CELL + STATION_INSET}
                width={CELL - STATION_INSET * 2}
                height={CELL - STATION_INSET * 2}
                cornerRadius={2}
                fill={COLOR.station}
                onClick={() => onSelect(station.id)}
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

        {selected && (
          <Rect
            x={selected.x * CELL}
            y={selected.y * CELL}
            width={CELL}
            height={CELL}
            stroke={COLOR.selection}
            strokeWidth={2}
            listening={false}
          />
        )}
      </Layer>

      <Layer>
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
                  onClick={() => onSelect(robot.id)}
                />
              ) : (
                <Circle
                  x={cx}
                  y={cy}
                  radius={ROBOT_RADIUS}
                  fill={COLOR.robot}
                  onClick={() => onSelect(robot.id)}
                />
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
    </>
  );
});
