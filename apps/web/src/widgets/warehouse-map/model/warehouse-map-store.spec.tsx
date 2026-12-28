import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { MAX_ZOOM, MIN_ZOOM, WHEEL_STEP } from '../lib/viewport';
import { EditorTool, SelectionType } from './types';
import { BUTTON_ZOOM_STEP, DEFAULT_ZOOM, warehouseMapStore } from './warehouse-map-store';

// Карта 20×20 клеток = 640×640 px при масштабе 1.
const MAP = { width: 20, height: 20 };
// Холст 800×640: карта 640px по высоте вписывается, по ширине остаётся 80px с каждой стороны.
const WIDE_VIEW = { width: 800, height: 640 };

const wrapper = ({ children }: { children: ReactNode }) => (
  <warehouseMapStore.Provider width={MAP.width} height={MAP.height}>
    {children}
  </warehouseMapStore.Provider>
);

const useMapStore = () => ({
  tool: warehouseMapStore.useStore((s) => s.activeTool),
  setTool: warehouseMapStore.useStore((s) => s.setActiveTool),
  selection: warehouseMapStore.useStore((s) => s.selection),
  select: warehouseMapStore.useStore((s) => s.select),
  clearSelection: warehouseMapStore.useStore((s) => s.clearSelection),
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
  it('стартует с ластиком, масштабом 100% и без выбора', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    expect(result.current.tool).toBe(EditorTool.ERASE);
    expect(result.current.zoom).toBe(DEFAULT_ZOOM);
    expect(result.current.selection).toBeNull();
  });

  it('меняет инструмент', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.setTool(EditorTool.STATION));

    expect(result.current.tool).toBe(EditorTool.STATION);
  });

  it('выбирает объект по типу и id и снимает выбор', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.select(SelectionType.ROBOT, 'robot-1'));
    expect(result.current.selection).toEqual({ type: SelectionType.ROBOT, id: 'robot-1' });

    act(() => result.current.clearSelection());
    expect(result.current.selection).toBeNull();
  });

  it('выбирает препятствие по координатам, id у него нет', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.select(SelectionType.OBSTACLE, '3,4'));
    expect(result.current.selection).toEqual({ type: SelectionType.OBSTACLE, id: '3,4' });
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
