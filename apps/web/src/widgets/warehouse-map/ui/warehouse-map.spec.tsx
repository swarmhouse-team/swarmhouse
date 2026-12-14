import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validWarehouseMap } from '@robots/shared';

import { renderWithProviders } from '@/shared/lib/test-utils';

import { WarehouseMap } from './warehouse-map';
import { WarehouseMapProvider } from './warehouse-map-provider';

const mocks = vi.hoisted(() => ({
  stage: vi.fn(),
}));

vi.mock('react-konva', () => ({
  Stage: (props: { children?: ReactNode; onWheel?: (e: unknown) => void }) => {
    mocks.stage(props);
    return <div data-testid="stage" />;
  },
  Layer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Line: () => null,
  Rect: () => null,
  Circle: () => null,
  Image: () => null,
  Text: () => null,
}));

class ResizeObserverMock {
  constructor(
    private callback: (entries: { contentRect: { width: number; height: number } }[]) => void,
  ) {}
  observe() {
    this.callback([{ contentRect: { width: 800, height: 640 } }]);
  }
  disconnect() {}
  unobserve() {}
}

const lastOnWheel = () => {
  const props = mocks.stage.mock.calls.at(-1)?.[0] as { onWheel: (e: unknown) => void };
  return props.onWheel;
};

/** Колесо над станцией: stage возвращает точку курсора, как у настоящего Konva. */
const wheel = (init: { deltaX?: number; deltaY?: number; ctrlKey?: boolean }) => {
  const evt = { deltaX: 0, deltaY: 0, ctrlKey: false, preventDefault: vi.fn(), ...init };
  const stage = { getPointerPosition: () => ({ x: 400, y: 320 }) };
  act(() => {
    lastOnWheel()({ evt, target: { getStage: () => stage } });
  });
  return evt;
};

const renderMap = () =>
  renderWithProviders(
    <WarehouseMapProvider map={validWarehouseMap}>
      <WarehouseMap map={validWarehouseMap} />
    </WarehouseMapProvider>,
  );

describe('WarehouseMap wheel', () => {
  beforeEach(() => {
    mocks.stage.mockClear();
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('зумит при щипке (ctrlKey)', () => {
    renderMap();

    const evt = wheel({ deltaY: -10, ctrlKey: true });

    expect(evt.preventDefault).toHaveBeenCalled();
    const stageProps = mocks.stage.mock.calls.at(-1)?.[0] as { scaleX: number };
    expect(stageProps.scaleX).toBeGreaterThan(1);
  });

  it('панорамирует двумя пальцами без ctrlKey и не меняет масштаб', () => {
    renderMap();
    // Увеличиваем карту щипком, чтобы её не сдерживали границы.
    wheel({ deltaY: -10, ctrlKey: true });
    const before = mocks.stage.mock.calls.at(-1)?.[0] as { scaleX: number; x: number; y: number };

    wheel({ deltaX: 0, deltaY: 30 });

    const after = mocks.stage.mock.calls.at(-1)?.[0] as { scaleX: number; y: number };
    expect(after.scaleX).toBe(before.scaleX);
    // Палец вниз (deltaY > 0) сдвигает карту вверх: Y уменьшается.
    expect(after.y).toBeLessThan(before.y);
  });

  it('панорамирует по горизонтали при deltaX', () => {
    renderMap();
    // 5 шагов щипка: карта 1032px больше холста 800px, по горизонтали есть куда двигать.
    for (let i = 0; i < 5; i++) wheel({ deltaY: -10, ctrlKey: true });
    const before = mocks.stage.mock.calls.at(-1)?.[0] as { scaleX: number; x: number };

    wheel({ deltaX: -30, deltaY: 0 });

    const after = mocks.stage.mock.calls.at(-1)?.[0] as { scaleX: number; x: number };
    expect(after.scaleX).toBe(before.scaleX);
    // Палец влево (deltaX < 0) сдвигает карту вправо: X увеличивается.
    expect(after.x).toBeGreaterThan(before.x);
  });
});
