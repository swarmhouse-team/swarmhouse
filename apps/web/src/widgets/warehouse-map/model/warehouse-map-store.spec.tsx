import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { EditorTool } from './types';
import {
  clampZoomIndex,
  getFitZoomIndex,
  warehouseMapStore,
  ZOOM_STEPS,
} from './warehouse-map-store';

const BASE_SIZE = 100;
const DEFAULT_INDEX = ZOOM_STEPS.indexOf(1);

const wrapper = ({ children }: { children: ReactNode }) => (
  <warehouseMapStore.Provider baseSize={BASE_SIZE}>{children}</warehouseMapStore.Provider>
);

describe('clampZoomIndex', () => {
  it('ограничивает индекс диапазоном шагов', () => {
    expect(clampZoomIndex(-1)).toBe(0);
    expect(clampZoomIndex(ZOOM_STEPS.length)).toBe(ZOOM_STEPS.length - 1);
    expect(clampZoomIndex(2)).toBe(2);
  });
});

describe('getFitZoomIndex', () => {
  it('выбирает максимальный шаг, который помещается в доступную ширину', () => {
    expect(getFitZoomIndex(BASE_SIZE, 1000)).toBe(ZOOM_STEPS.length - 1);
    expect(getFitZoomIndex(BASE_SIZE, 130)).toBe(ZOOM_STEPS.indexOf(1.25));
  });

  it('возвращает 0, если даже минимальный шаг не помещается', () => {
    expect(getFitZoomIndex(BASE_SIZE, 10)).toBe(0);
  });
});

describe('warehouseMapStore', () => {
  it('стартует с ластиком и масштабом 100%', () => {
    const { result } = renderHook(
      () => ({
        tool: warehouseMapStore.useStore((s) => s.activeTool),
        index: warehouseMapStore.useStore((s) => s.zoomIndex),
      }),
      { wrapper },
    );

    expect(result.current.tool).toBe(EditorTool.ERASE);
    expect(result.current.index).toBe(DEFAULT_INDEX);
  });

  it('меняет инструмент', () => {
    const { result } = renderHook(
      () => ({
        tool: warehouseMapStore.useStore((s) => s.activeTool),
        setTool: warehouseMapStore.useStore((s) => s.setActiveTool),
      }),
      { wrapper },
    );

    act(() => result.current.setTool(EditorTool.STATION));

    expect(result.current.tool).toBe(EditorTool.STATION);
  });

  it('зумит на шаг и не выходит за границы', () => {
    const { result } = renderHook(
      () => ({
        index: warehouseMapStore.useStore((s) => s.zoomIndex),
        zoomIn: warehouseMapStore.useStore((s) => s.zoomIn),
        zoomOut: warehouseMapStore.useStore((s) => s.zoomOut),
      }),
      { wrapper },
    );

    act(() => result.current.zoomIn());
    expect(result.current.index).toBe(DEFAULT_INDEX + 1);

    act(() => {
      for (let i = 0; i < ZOOM_STEPS.length; i++) result.current.zoomIn();
    });
    expect(result.current.index).toBe(ZOOM_STEPS.length - 1);

    act(() => {
      for (let i = 0; i < ZOOM_STEPS.length; i++) result.current.zoomOut();
    });
    expect(result.current.index).toBe(0);
  });

  it('вписывает карту в доступную ширину', () => {
    const { result } = renderHook(
      () => ({
        index: warehouseMapStore.useStore((s) => s.zoomIndex),
        zoomFit: warehouseMapStore.useStore((s) => s.zoomFit),
      }),
      { wrapper },
    );

    act(() => result.current.zoomFit(130));

    expect(result.current.index).toBe(ZOOM_STEPS.indexOf(1.25));
  });
});
