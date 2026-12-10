'use client';

import { useEffect, useRef, useState } from 'react';
import Konva from 'konva';
import { Group, Image as MapImage, Layer, Rect, Shape, Stage } from 'react-konva';

const CELL = 30;
const GRID = 20;
const SIZE = CELL * GRID;
const MARK_ARM = 3;
const ROBOT_STEP_MS = 600;
const ROBOT_CENTER = CELL / 2;
const ROBOT_BADGE_SCALE = CELL / 32;

const ICONS = {
  wall: 'warehouse-obstacle-svg/wall.svg',
  rack: 'warehouse-obstacle-svg/rack.svg',
  metalRack: 'warehouse-obstacle-svg/rack-metal.svg',
  station: 'warehouse-station-svg/station.svg',
  robot: 'robot-svg/robot.svg',
  workingBadge: 'robot-svg/badge-working.svg',
  carryingBadge: 'robot-svg/badge-carrying.svg',
} as const;

type Icon = keyof typeof ICONS;
type Cell = { col: number; row: number };
type Images = Partial<Record<Icon, HTMLImageElement>>;

const FIXTURES = [
  { icon: 'wall', col: 8, row: 5 },
  { icon: 'metalRack', col: 6, row: 5 },
  { icon: 'station', col: 3, row: 11 },
  { icon: 'station', col: 16, row: 12 },
  { icon: 'station', col: 3, row: 17 },
] as const;

const ROUTE = [
  {
    from: { col: 3, row: 12 },
    to: { col: 15, row: 12 },
    rotation: 0,
    badge: 'workingBadge',
    steps: 12,
  },
  {
    from: { col: 15, row: 12 },
    to: { col: 15, row: 16 },
    rotation: 90,
    badge: 'workingBadge',
    steps: 4,
  },
  {
    from: { col: 15, row: 16 },
    to: { col: 3, row: 16 },
    rotation: 180,
    badge: 'carryingBadge',
    steps: 12,
  },
  {
    from: { col: 3, row: 16 },
    to: { col: 3, row: 12 },
    rotation: 270,
    badge: 'carryingBadge',
    steps: 4,
  },
] as const;
const ROUTE_STEPS = ROUTE.reduce((total, leg) => total + leg.steps, 0);

function nearestCell(x: number, y: number): Cell {
  return { col: Math.round(x / CELL), row: Math.round(y / CELL) };
}

function canPlace({ col, row }: Cell) {
  if (col < 0 || col >= GRID || row < 0 || row >= GRID) return false;
  if (FIXTURES.some((cell) => cell.col === col && cell.row === row)) return false;

  return !ROUTE.some(({ from, to }) => {
    return (
      col >= Math.min(from.col, to.col) &&
      col <= Math.max(from.col, to.col) &&
      row >= Math.min(from.row, to.row) &&
      row <= Math.max(from.row, to.row)
    );
  });
}

function bound(position: number, scale: number) {
  return Math.max(SIZE - SIZE * scale, Math.min(0, position));
}

function loadIcon(path: string) {
  return new Promise<HTMLImageElement | undefined>((resolve) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(undefined);
    image.src = `/map-icons/${path}`;
  });
}

function drawGrid(context: Konva.Context, shape: Konva.Shape) {
  context.beginPath();
  for (let row = 0; row <= GRID; row++) {
    for (let col = 0; col <= GRID; col++) {
      const x = col * CELL;
      const y = row * CELL;

      context.moveTo(x - MARK_ARM, y);
      context.lineTo(x + MARK_ARM, y);
      context.moveTo(x, y - MARK_ARM);
      context.lineTo(x, y + MARK_ARM);
    }
  }
  context.strokeShape(shape);
}

export default function WarehouseDemo() {
  const stageRef = useRef<Konva.Stage>(null);
  const robotRef = useRef<Konva.Group>(null);
  const robotBodyRef = useRef<Konva.Image>(null);
  const robotBadgeRef = useRef<Konva.Image>(null);

  const [images, setImages] = useState<Images | null>(null);
  const [object, setObject] = useState<Cell>({ col: 5, row: 5 });
  const [preview, setPreview] = useState<Cell | null>(null);

  useEffect(() => {
    let active = true;
    const entries = Object.entries(ICONS);
    void Promise.all(
      entries.map(async ([icon, path]) => [icon, await loadIcon(path)] as const),
    ).then((loaded) => {
      if (active) setImages(Object.fromEntries(loaded));
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const robot = robotRef.current;
    const body = robotBodyRef.current;
    const badge = robotBadgeRef.current;
    if (!robot || !body || !badge || !images) return;

    const animation = new Konva.Animation((frame) => {
      if (!frame) return;

      let step = (frame.time / ROBOT_STEP_MS) % ROUTE_STEPS;
      for (const { from, to, rotation, badge: badgeIcon, steps } of ROUTE) {
        if (step < steps) {
          const progress = step / steps;
          robot.position({
            x: (from.col + (to.col - from.col) * progress) * CELL,
            y: (from.row + (to.row - from.row) * progress) * CELL,
          });
          if (body.rotation() !== rotation) body.rotation(rotation);
          const badgeImage = images[badgeIcon];
          if (badge.image() !== badgeImage) badge.image(badgeImage);
          break;
        }
        step -= steps;
      }
    }, robot.getLayer());

    animation.start();
    return () => {
      animation.stop();
    };
  }, [images]);

  function zoom(event: Konva.KonvaEventObject<WheelEvent>) {
    event.evt.preventDefault();

    const stage = stageRef.current;
    const pointer = stage?.getPointerPosition();
    if (!stage || !pointer) return;

    const oldScale = stage.scaleX();
    const scale = Math.max(1, Math.min(3, oldScale * Math.exp(-event.evt.deltaY * 0.002)));
    const mapX = (pointer.x - stage.x()) / oldScale;
    const mapY = (pointer.y - stage.y()) / oldScale;

    stage.scale({ x: scale, y: scale });
    stage.position({
      x: bound(pointer.x - mapX * scale, scale),
      y: bound(pointer.y - mapY * scale, scale),
    });
  }

  return (
    <main style={{ padding: 20 }}>
      <h1>Прототип карты склада</h1>
      <p>
        Колесо — зум. После зума потяни фон, чтобы сдвинуть карту. Стеллаж с карамельными секциями
        можно переносить по свободным клеткам.
      </p>
      {images && Object.values(images).some((image) => !image) && (
        <p role="status">Некоторые иконки не загрузились.</p>
      )}

      <div style={{ overflowX: 'auto' }}>
        <Stage
          ref={stageRef}
          width={SIZE}
          height={SIZE}
          style={{ background: '#fff', outline: '1px solid #94a3b8' }}
          draggable
          onWheel={zoom}
          dragBoundFunc={(position) => {
            const scale = stageRef.current?.scaleX() ?? 1;

            return {
              x: bound(position.x, scale),
              y: bound(position.y, scale),
            };
          }}
        >
          <Layer listening={false}>
            <Shape
              sceneFunc={drawGrid}
              stroke="#d3d9e2"
              strokeWidth={1}
              strokeScaleEnabled={false}
            />
            {FIXTURES.map(({ icon, col, row }) => (
              <MapImage
                key={`${col}-${row}`}
                image={images?.[icon]}
                x={col * CELL}
                y={row * CELL}
                width={CELL}
                height={CELL}
              />
            ))}
          </Layer>

          <Layer>
            {images?.rack && (
              <MapImage
                image={images.rack}
                x={object.col * CELL}
                y={object.row * CELL}
                width={CELL}
                height={CELL}
                draggable
                onDragMove={(event) => {
                  const node = event.target;
                  setPreview(nearestCell(node.x(), node.y()));
                }}
                onDragEnd={(event) => {
                  const node = event.target;
                  const cell = nearestCell(node.x(), node.y());
                  const allowed = canPlace(cell);
                  const next = allowed ? cell : object;
                  node.position({ x: next.col * CELL, y: next.row * CELL });

                  if (allowed) setObject(next);
                  setPreview(null);
                }}
              />
            )}

            {preview && (
              <Rect
                x={preview.col * CELL}
                y={preview.row * CELL}
                width={CELL}
                height={CELL}
                stroke={canPlace(preview) ? '#22c55e' : '#ef4444'}
                strokeWidth={3}
                listening={false}
              />
            )}
          </Layer>

          <Layer listening={false}>
            {images?.robot && (
              <Group ref={robotRef} x={ROUTE[0].from.col * CELL} y={ROUTE[0].from.row * CELL}>
                <MapImage
                  ref={robotBodyRef}
                  image={images.robot}
                  x={ROBOT_CENTER}
                  y={ROBOT_CENTER}
                  offsetX={ROBOT_CENTER}
                  offsetY={ROBOT_CENTER}
                  width={CELL}
                  height={CELL}
                />
                <MapImage
                  ref={robotBadgeRef}
                  image={images[ROUTE[0].badge]}
                  x={19 * ROBOT_BADGE_SCALE}
                  y={ROBOT_BADGE_SCALE}
                  width={12 * ROBOT_BADGE_SCALE}
                  height={12 * ROBOT_BADGE_SCALE}
                />
              </Group>
            )}
          </Layer>
        </Stage>
      </div>
    </main>
  );
}
