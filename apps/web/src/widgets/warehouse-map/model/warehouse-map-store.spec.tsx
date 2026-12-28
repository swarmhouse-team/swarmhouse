import { act, renderHook } from '@testing-library/react';
import { warehouseMapMock } from '@robots/shared';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { MAX_ZOOM, MIN_ZOOM, WHEEL_STEP } from '../lib/viewport';
import { EditorTool } from './types';
import { BUTTON_ZOOM_STEP, DEFAULT_ZOOM, warehouseMapStore } from './warehouse-map-store';

// Карта 20×20 клеток = 640×640 px при масштабе 1.
// Холст 800×640: карта 640px по высоте вписывается, по ширине остаётся 80px с каждой стороны.
const WIDE_VIEW = { width: 800, height: 640 };

const wrapper = ({ children }: { children: ReactNode }) => (
  <warehouseMapStore.Provider map={warehouseMapMock}>{children}</warehouseMapStore.Provider>
);

const useMapStore = () => ({
  tool: warehouseMapStore.useStore((s) => s.activeTool),
  setTool: warehouseMapStore.useStore((s) => s.setActiveTool),
  selectedId: warehouseMapStore.useStore((s) => s.selectedId),
  select: warehouseMapStore.useStore((s) => s.select),
  zoom: warehouseMapStore.useStore((s) => s.zoom),
  position: warehouseMapStore.useStore((s) => s.position),
  setViewport: warehouseMapStore.useStore((s) => s.setViewport),
  zoomIn: warehouseMapStore.useStore((s) => s.zoomIn),
  zoomOut: warehouseMapStore.useStore((s) => s.zoomOut),
  center: warehouseMapStore.useStore((s) => s.center),
  pan: warehouseMapStore.useStore((s) => s.pan),
  setPosition: warehouseMapStore.useStore((s) => s.setPosition),
  zoomAt: warehouseMapStore.useStore((s) => s.zoomAt),
});

describe('warehouseMapStore', () => {
  it('добавляет все три вида объектов в собственный черновик', () => {
    const { result } = renderHook(warehouseMapStore.useStoreApi, { wrapper });
    const { getState } = result.current;
    const initial = getState().map;
    expect(getState().isDirty).toBe(false);
    getState().addObject('station', { x: 0, y: 0 });
    getState().addObject('robot', { x: 0, y: 1 });
    getState().addObject('obstacle', { x: 0, y: 2 });
    const { map, isDirty } = getState();
    expect(isDirty).toBe(true);
    expect(map.stations.at(-1)).toMatchObject({ name: 'Станция 4', x: 0, y: 0 });
    expect(map.robots.at(-1)).toMatchObject({ name: 'R4', x: 0, y: 1 });
    expect(map.obstacles).toEqual([...initial.obstacles, { x: 0, y: 2 }]);
    const ids = [...map.stations, ...map.robots].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(initial.stations).toHaveLength(3);
    expect(initial.robots).toHaveLength(3);
  });

  it('ошибка, возврат на место и перенос отсутствующего объекта сохраняют состояние', () => {
    const { result } = renderHook(warehouseMapStore.useStoreApi, { wrapper });
    const { getState } = result.current;
    const initial = getState();
    const robot = initial.map.robots[0]!;
    const moving = { kind: 'robot' as const, id: robot.id };
    initial.addObject('station', robot);
    initial.addObject('obstacle', { x: -1, y: 0 });
    initial.moveObject(moving, robot);
    initial.moveObject(moving, initial.map.obstacles[0]!);
    initial.moveObject({ kind: 'station', id: 'missing' }, { x: 0, y: 0 });
    expect(getState()).toBe(initial);
  });

  it('переносит препятствие, робота и станцию с сохранением имени, id и количества', () => {
    const { result } = renderHook(warehouseMapStore.useStoreApi, { wrapper });
    const { getState } = result.current;
    const initial = getState().map;
    const robot = initial.robots[0]!;
    const station = initial.stations[0]!;
    getState().moveObject({ kind: 'robot', id: robot.id }, { x: 0, y: 0 });
    expect(getState().isDirty).toBe(true);
    getState().moveObject({ kind: 'station', id: station.id }, { x: 0, y: 1 });
    getState().moveObject({ kind: 'obstacle', from: initial.obstacles[0]! }, { x: 0, y: 2 });
    const { map } = getState();
    expect(map.robots).toEqual([{ ...robot, x: 0, y: 0 }, ...initial.robots.slice(1)]);
    expect(map.stations).toEqual([{ ...station, x: 0, y: 1 }, ...initial.stations.slice(1)]);
    expect(map.obstacles).toEqual([{ x: 0, y: 2 }, ...initial.obstacles.slice(1)]);
    getState().addObject('robot', { x: 0, y: 0 });
    expect(getState().map).toBe(map);
    expect(getState().isDirty).toBe(true);
  });

  it('стартует с ластиком, масштабом 100% и без выбора', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    expect(result.current.tool).toBe(EditorTool.ERASE);
    expect(result.current.zoom).toBe(DEFAULT_ZOOM);
    expect(result.current.selectedId).toBeNull();
  });

  it('меняет инструмент', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.setTool(EditorTool.STATION));

    expect(result.current.tool).toBe(EditorTool.STATION);
  });

  it('выбирает и снимает выбор объекта', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.select('robot-1'));
    expect(result.current.selectedId).toBe('robot-1');

    act(() => result.current.select(null));
    expect(result.current.selectedId).toBeNull();
  });

  it('центрирует карту при первом получении размера холста', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.setViewport(WIDE_VIEW));

    // 640px карта в холсте 800×640: отступ 80px по X, по Y 0
    expect(result.current.position).toEqual({ x: 80, y: 0 });
  });

  it('не сбивает позицию при последующем изменении размера холста', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));
    act(() => result.current.pan(-200, -50));
    const moved = result.current.position;

    act(() => result.current.setViewport({ width: 1000, height: 700 }));

    expect(result.current.position).toEqual(moved);
  });

  it('зумит кнопками непрерывно и не выходит за MIN_ZOOM и MAX_ZOOM', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));

    act(() => result.current.zoomIn());
    expect(result.current.zoom).toBeCloseTo(BUTTON_ZOOM_STEP);

    act(() => {
      for (let i = 0; i < 20; i++) result.current.zoomIn();
    });
    expect(result.current.zoom).toBe(MAX_ZOOM);

    act(() => {
      for (let i = 0; i < 40; i++) result.current.zoomOut();
    });
    expect(result.current.zoom).toBe(MIN_ZOOM);
  });

  it('кнопки зума сохраняют точку центра холста', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));
    const center = { x: WIDE_VIEW.width / 2, y: WIDE_VIEW.height / 2 };
    const worldBefore = {
      x: (center.x - result.current.position.x) / result.current.zoom,
      y: (center.y - result.current.position.y) / result.current.zoom,
    };

    act(() => result.current.zoomIn());

    const worldAfter = {
      x: (center.x - result.current.position.x) / result.current.zoom,
      y: (center.y - result.current.position.y) / result.current.zoom,
    };
    expect(worldAfter.x).toBeCloseTo(worldBefore.x);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y);
  });

  it('center возвращает масштаб 100% и центрирует карту', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));
    act(() => result.current.zoomIn());
    act(() => result.current.pan(-500, -300));

    act(() => result.current.center());

    expect(result.current.zoom).toBe(DEFAULT_ZOOM);
    expect(result.current.position).toEqual({ x: 80, y: 0 });
  });

  it('pan двигает карту без ограничения границами', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));

    act(() => result.current.pan(-5000, 0));

    // Холст бесконечный: карту можно увести далеко за край
    expect(result.current.position.x).toBe(80 - 5000);
  });

  it('setPosition задаёт позицию без ограничения границами', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));

    act(() => result.current.setPosition({ x: -1000, y: 300 }));

    expect(result.current.position).toEqual({ x: -1000, y: 300 });
  });

  it('зумит колесом на шаг WHEEL_STEP', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));

    act(() => result.current.zoomAt({ x: 400, y: 320 }, -100));

    expect(result.current.zoom).toBeCloseTo(WHEEL_STEP);
  });
});
