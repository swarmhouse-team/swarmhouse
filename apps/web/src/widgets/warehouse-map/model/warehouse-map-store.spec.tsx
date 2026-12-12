import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { MAX_ZOOM, MIN_ZOOM, WHEEL_STEP } from '../lib/viewport';
import { EditorTool } from './types';
import { BUTTON_ZOOM_STEP, warehouseMapStore } from './warehouse-map-store';

// Карта 20×20 клеток = 640×640 px при масштабе 1.
const MAP = { width: 20, height: 20 };
// Холст 800×640: по высоте карта вписывается ровно (fit = 1), по ширине остаётся 80px с каждой стороны.
const WIDE_VIEW = { width: 800, height: 640 };
// Холст 320×320: карта больше холста, fit = 0.5.
const SMALL_VIEW = { width: 320, height: 320 };

const wrapper = ({ children }: { children: ReactNode }) => (
  <warehouseMapStore.Provider width={MAP.width} height={MAP.height}>
    {children}
  </warehouseMapStore.Provider>
);

const useMapStore = () => ({
  tool: warehouseMapStore.useStore((s) => s.activeTool),
  setTool: warehouseMapStore.useStore((s) => s.setActiveTool),
  selectedId: warehouseMapStore.useStore((s) => s.selectedId),
  select: warehouseMapStore.useStore((s) => s.select),
  zoom: warehouseMapStore.useStore((s) => s.zoom),
  fitZoom: warehouseMapStore.useStore((s) => s.fitZoom),
  position: warehouseMapStore.useStore((s) => s.position),
  setViewport: warehouseMapStore.useStore((s) => s.setViewport),
  zoomIn: warehouseMapStore.useStore((s) => s.zoomIn),
  zoomOut: warehouseMapStore.useStore((s) => s.zoomOut),
  fit: warehouseMapStore.useStore((s) => s.fit),
  pan: warehouseMapStore.useStore((s) => s.pan),
  setPosition: warehouseMapStore.useStore((s) => s.setPosition),
  zoomAt: warehouseMapStore.useStore((s) => s.zoomAt),
});

describe('warehouseMapStore', () => {
  it('стартует с ластиком, масштабом 100% и без выбора', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    expect(result.current.tool).toBe(EditorTool.ERASE);
    expect(result.current.zoom).toBe(1);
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

  it('пересчитывает fitZoom при изменении холста', () => {
    const { result } = renderHook(useMapStore, { wrapper });

    act(() => result.current.setViewport(SMALL_VIEW));

    expect(result.current.fitZoom).toBe(0.5);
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

  it('отдаляет ниже «карты целиком», если карта больше холста', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(SMALL_VIEW));
    expect(result.current.fitZoom).toBe(0.5);

    act(() => {
      for (let i = 0; i < 10; i++) result.current.zoomOut();
    });

    expect(result.current.zoom).toBe(MIN_ZOOM);
  });

  it('отдаляет ниже «карты целиком», даже если та больше 100% (широкий холст)', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    // 640px карта в холсте 2000×1200: fit = min(2000/640, 1200/640) ≈ 1.875 (≈187%)
    act(() => result.current.setViewport({ width: 2000, height: 1200 }));
    act(() => result.current.fit());
    const fit = result.current.fitZoom;
    expect(fit).toBeGreaterThan(1.8);

    act(() => result.current.zoomOut());

    expect(result.current.zoom).toBeCloseTo(fit / BUTTON_ZOOM_STEP);
    expect(result.current.zoom).toBeLessThan(fit);
  });

  it('вписывает карту целиком и центрирует её по свободной оси', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));
    act(() => result.current.zoomIn());

    act(() => result.current.fit());

    expect(result.current.zoom).toBe(result.current.fitZoom);
    // 640px карта в 800px холсте: отступ по 80px слева
    expect(result.current.position).toEqual({ x: 80, y: 0 });
  });

  it('не даёт перетаскивать большую карту за край холста', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(SMALL_VIEW));

    act(() => result.current.pan(-1000, 0));

    // край карты (640px) у правого края холста (320px): сдвиг не меньше 320 - 640
    expect(result.current.position.x).toBe(SMALL_VIEW.width - 640);
  });

  it('не двигает маленькую карту, которая уже центрирована', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));
    act(() => result.current.fit());

    act(() => result.current.pan(-500, 0));

    expect(result.current.position).toEqual({ x: 80, y: 0 });
  });

  it('зумит колесом на шаг WHEEL_STEP', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(WIDE_VIEW));

    act(() => result.current.zoomAt({ x: 400, y: 320 }, -100));

    expect(result.current.zoom).toBeCloseTo(WHEEL_STEP);
  });

  it('применяет границы при абсолютной установке позиции', () => {
    const { result } = renderHook(useMapStore, { wrapper });
    act(() => result.current.setViewport(SMALL_VIEW));

    act(() => result.current.setPosition({ x: -1000, y: 0 }));
    expect(result.current.position.x).toBe(SMALL_VIEW.width - 640);

    act(() => result.current.setPosition({ x: 100, y: 0 }));
    expect(result.current.position.x).toBe(0);
  });
});
