'use client';
import { Fragment, memo, useMemo } from 'react';
import type Konva from 'konva';
import { Circle, Layer, Rect, Shape, Text } from 'react-konva';
import type { WarehouseMapBody } from '@robots/shared';
import { CELL } from '../../lib/viewport';

import { COLOR, LABEL_FONT_SIZE, ROBOT_RADIUS } from './map-palette';

const ARM = 4;
// Технические значения Konva-пропсов, не текст для пользователя.
const BOLD = 'bold' as const;
const MIDDLE = 'middle' as const;
/** Отступ маркера станции внутри клетки, px (как в макете: 5 из 44). */
const STATION_INSET = 4;
/** Радиус скругления маркера станции, px. */
const STATION_RADIUS = 6;
/** Радиус скругления внешних углов препятствий, px (как в макете: 7 из 44). */
const OBSTACLE_RADIUS = 5;
/** Наложение препятствий на соседей, чтобы не было швов между клетками. */
const OBSTACLE_OVERLAP = 0.5;

/** Короткая метка станции: первые две буквы названия, первая заглавная. */
const stationShortLabel = (name: string): string => {
  const head = name.trim().slice(0, 2);
  return head.charAt(0).toUpperCase() + head.slice(1);
};

/** Короткая метка робота: первые три символа имени. */
const robotShortLabel = (name: string): string => name.slice(0, 3);

/**
 * Радиусы углов клетки препятствия в порядке [верх-лев, верх-прав, низ-прав, низ-лев].
 * Скругляется только внешний угол, у которого обе соседние клетки свободны.
 */
const obstacleCorners = (
  x: number,
  y: number,
  has: (x: number, y: number) => boolean,
): [number, number, number, number] => {
  const up = has(x, y - 1);
  const down = has(x, y + 1);
  const left = has(x - 1, y);
  const right = has(x + 1, y);
  return [
    !up && !left ? OBSTACLE_RADIUS : 0,
    !up && !right ? OBSTACLE_RADIUS : 0,
    !down && !right ? OBSTACLE_RADIUS : 0,
    !down && !left ? OBSTACLE_RADIUS : 0,
  ];
};

interface MapCanvasProps {
  map: WarehouseMapBody;
  /** Id выбранной станции или робота. */
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/**
 * Сетка «+» в центре каждой клетки. Вся сетка рисуется одним `Shape` с одним `stroke`,
 * а не отдельными узлами `Line` на каждую клетку: для карты 100×100 это 20 000 узлов React и Konva.
 */
const buildGridSceneFunc =
  (width: number, height: number) => (context: Konva.Context, shape: Konva.Shape) => {
    context.beginPath();
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const cx = col * CELL + CELL / 2;
        const cy = row * CELL + CELL / 2;
        context.moveTo(cx - ARM, cy);
        context.lineTo(cx + ARM, cy);
        context.moveTo(cx, cy - ARM);
        context.lineTo(cx, cy + ARM);
      }
    }
    context.strokeShape(shape);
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
  const gridSceneFunc = useMemo(
    () => buildGridSceneFunc(map.width, map.height),
    [map.width, map.height],
  );
  const obstacleSet = useMemo(
    () => new Set(map.obstacles.map((obstacle) => `${obstacle.x},${obstacle.y}`)),
    [map.obstacles],
  );
  const hasObstacle = (x: number, y: number) => obstacleSet.has(`${x},${y}`);

  // Станции первыми, затем роботы: тот же приоритет, что и у [...stations, ...robots].find.
  const selected =
    map.stations.find((station) => station.id === selectedId) ??
    map.robots.find((robot) => robot.id === selectedId);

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
        <Shape
          sceneFunc={gridSceneFunc}
          stroke={COLOR.grid}
          strokeWidth={1}
          listening={false}
        />
      </Layer>

      <Layer>
        {map.obstacles.map((obstacle) => (
          <Rect
            key={`obstacle-${obstacle.x}-${obstacle.y}`}
            x={obstacle.x * CELL - OBSTACLE_OVERLAP}
            y={obstacle.y * CELL - OBSTACLE_OVERLAP}
            width={CELL + OBSTACLE_OVERLAP * 2}
            height={CELL + OBSTACLE_OVERLAP * 2}
            cornerRadius={obstacleCorners(obstacle.x, obstacle.y, hasObstacle)}
            fill={COLOR.obstacle}
            listening={false}
          />
        ))}

        {map.stations.map((station) => (
          <Fragment key={station.id}>
            <Rect
              x={station.x * CELL + STATION_INSET}
              y={station.y * CELL + STATION_INSET}
              width={CELL - STATION_INSET * 2}
              height={CELL - STATION_INSET * 2}
              cornerRadius={STATION_RADIUS}
              fill={COLOR.station}
              onClick={() => onSelect(station.id)}
            />
            <Text
              x={station.x * CELL + STATION_INSET}
              y={station.y * CELL + STATION_INSET}
              width={CELL - STATION_INSET * 2}
              height={CELL - STATION_INSET * 2}
              text={stationShortLabel(station.name)}
              fontSize={LABEL_FONT_SIZE}
              fontStyle={BOLD}
              fill={COLOR.markerText}
              align="center"
              verticalAlign={MIDDLE}
              // Konva-проп, не текст для пользователя.
              // eslint-disable-next-line i18next/no-literal-string
              wrap="none"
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
              <Circle
                x={cx}
                y={cy}
                radius={ROBOT_RADIUS}
                fill={COLOR.robot}
                onClick={() => onSelect(robot.id)}
              />
              <Text
                x={cx - ROBOT_RADIUS}
                y={cy - ROBOT_RADIUS}
                width={ROBOT_RADIUS * 2}
                height={ROBOT_RADIUS * 2}
                text={robotShortLabel(robot.name)}
                fontSize={LABEL_FONT_SIZE}
                fontStyle={BOLD}
                fill={COLOR.markerText}
                align="center"
                verticalAlign={MIDDLE}
                // Konva-проп, не текст для пользователя.
                // eslint-disable-next-line i18next/no-literal-string
                wrap="none"
                listening={false}
              />
            </Fragment>
          );
        })}
      </Layer>
    </>
  );
});
