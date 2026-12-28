'use client';
import { Fragment, memo, useMemo } from 'react';
import type Konva from 'konva';
import { Circle, Image as MapImage, Layer, Line, Rect, Shape, Text } from 'react-konva';
import type { WarehouseMapBody } from '@robots/shared';
import { CELL } from '../../lib/viewport';
import { useMapIcons } from '../../model/use-map-icons';

import { COLOR, LABEL_FONT_SIZE, ROBOT_RADIUS, STATION_INSET } from './map-palette';

const ARM = 4;

/** Код основной (левой) кнопки мыши по стандарту DOM. */
const BUTTON_LEFT = 0;
/** Радиус скругления внешних углов препятствий, px. */
const OBSTACLE_RADIUS = 5;
/** Наложение препятствий на соседей, чтобы не было швов между клетками. */
const OBSTACLE_OVERLAP = 0.5;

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
  route?: WarehouseMapBody['obstacles'];
  highlightedStationIds?: string[];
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
  const icons = useMapIcons();

  // Выбор только левой кнопкой: правый отпуск над объектом после перетаскивания карты не выделяет его.
  const handleSelect = (id: string) => (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button === BUTTON_LEFT) onSelect(id);
  };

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
        <Shape sceneFunc={gridSceneFunc} stroke={COLOR.grid} strokeWidth={1} listening={false} />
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
              x={obstacle.x * CELL - OBSTACLE_OVERLAP}
              y={obstacle.y * CELL - OBSTACLE_OVERLAP}
              width={CELL + OBSTACLE_OVERLAP * 2}
              height={CELL + OBSTACLE_OVERLAP * 2}
              cornerRadius={obstacleCorners(obstacle.x, obstacle.y, hasObstacle)}
              fill={COLOR.obstacle}
              listening={false}
            />
          ),
        )}

        {!!props.route?.length && (
          <Line
            points={props.route.flatMap(({ x, y }) => [(x + 0.5) * CELL, (y + 0.5) * CELL])}
            stroke={COLOR.robot}
            strokeWidth={4}
            listening={false}
          />
        )}
        {map.stations.map((station) => (
          <Fragment key={station.id}>
            {props.highlightedStationIds?.includes(station.id) && (
              <Rect
                x={station.x * CELL}
                y={station.y * CELL}
                width={CELL}
                height={CELL}
                stroke={COLOR.robot}
                strokeWidth={4}
                listening={false}
              />
            )}
            {icons.station ? (
              <MapImage
                x={station.x * CELL}
                y={station.y * CELL}
                width={CELL}
                height={CELL}
                image={icons.station}
                onClick={handleSelect(station.id)}
              />
            ) : (
              <Rect
                x={station.x * CELL + STATION_INSET}
                y={station.y * CELL + STATION_INSET}
                width={CELL - STATION_INSET * 2}
                height={CELL - STATION_INSET * 2}
                cornerRadius={2}
                fill={COLOR.station}
                onClick={handleSelect(station.id)}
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
                  onClick={handleSelect(robot.id)}
                />
              ) : (
                <Circle
                  x={cx}
                  y={cy}
                  radius={ROBOT_RADIUS}
                  fill={COLOR.robot}
                  onClick={handleSelect(robot.id)}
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
