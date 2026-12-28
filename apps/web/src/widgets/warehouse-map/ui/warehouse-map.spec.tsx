import { act, fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validWarehouseMap } from '@robots/shared';

import { renderWithProviders } from '@/shared/lib/test-utils';

import { WarehouseMap } from './warehouse-map';
import { WarehouseMapToolbar } from './warehouse-map-controls';
import { AddObjectsPanel } from './add-objects-panel';
import { warehouseMapStore } from '../model/warehouse-map-store';
import { CELL } from '../lib/viewport';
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

const lastStageProps = () => mocks.stage.mock.calls.at(-1)?.[0] as Record<string, unknown>;

const lastOnWheel = () => lastStageProps().onWheel as (e: unknown) => void;

function expectTransparentDragImage(setDragImage: ReturnType<typeof vi.fn>) {
  const [image, x, y] = setDragImage.mock.calls[0]!;
  expect(image).toBeInstanceOf(HTMLImageElement);
  expect(image).toBeInTheDocument();
  expect(image.getAttribute('src')).toMatch(/^data:image\/gif;base64,/);
  expect([image.width, image.height, x, y]).toEqual([1, 1, 0, 0]);
}

/** Колесо над станцией: stage возвращает точку курсора, как у настоящего Konva. */
const wheel = (init: { deltaX?: number; deltaY?: number; ctrlKey?: boolean }) => {
  const evt = { deltaX: 0, deltaY: 0, ctrlKey: false, preventDefault: vi.fn(), ...init };
  const stage = { getPointerPosition: () => ({ x: 400, y: 320 }) };
  act(() => {
    lastOnWheel()({ evt, target: { getStage: () => stage } });
  });
  return evt;
};

/** Событие мыши из Konva: `button` 0 — левая, 2 — правая. */
const mouse = (
  handler: 'onMouseDown' | 'onClick',
  init: { button: number; clientX?: number; clientY?: number; target?: unknown },
) => {
  const evt = { button: init.button, clientX: init.clientX ?? 0, clientY: init.clientY ?? 0 };
  const props = lastStageProps() as Record<string, (e: unknown) => void>;
  act(() => {
    props[handler]?.({ evt: { ...evt, preventDefault: vi.fn() }, target: init.target });
  });
};

/** Перетаскивание правой кнопкой слушает `window`, поэтому движение и отпускание шлём туда же. */
const windowMouse = (
  type: 'mousemove' | 'mouseup',
  init: { clientX?: number; clientY?: number },
) => {
  act(() => {
    window.dispatchEvent(
      new MouseEvent(type, { clientX: init.clientX ?? 0, clientY: init.clientY ?? 0 }),
    );
  });
};

const renderMap = () =>
  renderWithProviders(
    <WarehouseMapProvider map={validWarehouseMap}>
      <WarehouseMap map={validWarehouseMap} />
    </WarehouseMapProvider>,
  );

describe('перетаскивание карточки', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { x: 2, y: 1, valid: true },
    { x: 1, y: 1, valid: false },
    { x: -1, y: 1, valid: false },
  ])('проверяет превью и drop в клетку $x, $y после зума и сдвига', ({ x, y, valid }) => {
    function DraftMap() {
      const map = warehouseMapStore.useStore((s) => s.map);
      return (
        <>
          <WarehouseMap map={map} />
          <output>{JSON.stringify(map.robots)}</output>
        </>
      );
    }
    renderWithProviders(
      <WarehouseMapProvider map={validWarehouseMap}>
        <DraftMap />
        <AddObjectsPanel />
      </WarehouseMapProvider>,
    );
    wheel({ deltaY: -10, ctrlKey: true });
    wheel({ deltaX: 35, deltaY: -10 });
    const stage = lastStageProps() as { x: number; y: number; scaleX: number };
    const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn() };
    const card = screen.getByRole('button', { name: 'Робот' });
    fireEvent.dragStart(card, { dataTransfer });
    expect(card.querySelector('img')).toHaveAttribute('src', '/map-icons/robot-svg/robot.svg');
    expectTransparentDragImage(dataTransfer.setDragImage);
    const zone = screen.getByRole('region');
    const rect = new DOMRect(30, 50, 800, 640);
    vi.spyOn(zone, 'getBoundingClientRect').mockReturnValue(rect);
    const size = CELL * stage.scaleX;
    const point = {
      clientX: rect.left + stage.x + (x + 0.5) * size,
      clientY: rect.top + stage.y + (y + 0.5) * size,
    };
    function drag(type: string) {
      const event = new MouseEvent(type, { ...point, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
      fireEvent(zone, event);
    }
    drag('dragover');
    expect(zone.firstElementChild).toHaveClass(valid ? 'border-blue-600' : 'border-red-600');
    expect(zone.firstElementChild).toHaveStyle({
      left: `${stage.x + x * size}px`,
      top: `${stage.y + y * size}px`,
    });
    drag('drop');
    expect(screen.queryByRole('region')).toBeNull();
    const robots = JSON.parse(screen.getByRole('status').textContent!);
    if (valid) expect(robots.at(-1)).toMatchObject({ name: 'R3', x, y });
    else expect(robots).toEqual(validWarehouseMap.robots);
  });
});

describe('перемещение с карты', () => {
  beforeEach(() => vi.stubGlobal('ResizeObserver', ResizeObserverMock));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { list: 'robots', x: 2, y: 1, outcome: 'move' },
    { list: 'stations', x: 2, y: 1, outcome: 'move' },
    { list: 'obstacles', x: 2, y: 1, outcome: 'move' },
    { list: 'robots', x: 3, y: 12, outcome: 'same' },
    { list: 'stations', x: 8, y: 5, outcome: 'occupied' },
    { list: 'robots', x: -1, y: 2, outcome: 'outside' },
    { list: 'obstacles', x: 2, y: 1, outcome: 'cancel' },
  ] as const)('$list: $outcome', ({ list, x, y, outcome }) => {
    function Draft() {
      const map = warehouseMapStore.useStore((s) => s.map);
      const dirty = warehouseMapStore.useStore((s) => s.isDirty);
      return (
        <>
          <WarehouseMap map={map} />
          <output>{JSON.stringify({ map, dirty })}</output>
        </>
      );
    }
    renderWithProviders(
      <WarehouseMapProvider map={validWarehouseMap}>
        <Draft />
      </WarehouseMapProvider>,
    );
    wheel({ deltaY: -10, ctrlKey: true });
    wheel({ deltaX: -45, deltaY: -15 });
    const stage = lastStageProps() as { x: number; y: number; scaleX: number };
    const size = CELL * stage.scaleX;
    const rect = new DOMRect(30, 50, 800, 640);
    const point = (cell: { x: number; y: number }) => ({
      clientX: rect.left + stage.x + (cell.x + 0.5) * size,
      clientY: rect.top + stage.y + (cell.y + 0.5) * size,
    });
    const slot = screen.getByTestId('stage').parentElement!;
    vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue(rect);
    const initial = validWarehouseMap[list];
    fireEvent.mouseDown(slot, { button: 0, ...point(initial[0]!) });
    expect(slot.draggable).toBe(true);
    const transfer = { setData: vi.fn(), setDragImage: vi.fn() };
    fireEvent.dragStart(slot, { dataTransfer: transfer });
    expectTransparentDragImage(transfer.setDragImage);
    const zone = screen.getByRole('region');
    vi.spyOn(zone, 'getBoundingClientRect').mockReturnValue(rect);
    expect(zone.firstElementChild).toHaveClass('border-dashed');
    const send = (type: string) => {
      const event = new MouseEvent(type, { ...point({ x, y }), bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: transfer });
      fireEvent(zone, event);
    };
    send('dragover');
    const invalid = outcome === 'outside' || outcome === 'occupied';
    expect(zone.lastElementChild).toHaveClass(invalid ? 'border-red-600' : 'border-blue-600');
    if (outcome !== 'cancel') send('drop');
    fireEvent.dragEnd(slot, { dataTransfer: transfer });
    expect(screen.queryByRole('region')).toBeNull();
    const draft = JSON.parse(screen.getByRole('status').textContent!);
    expect(draft.dirty).toBe(outcome === 'move');
    expect(draft.map[list]).toEqual(
      outcome === 'move' ? [{ ...initial[0], x, y }, ...initial.slice(1)] : initial,
    );
    if (invalid)
      expect(screen.getByRole('alert')).toHaveTextContent(
        outcome === 'outside' ? /пределами/ : /Препятствие/,
      );
    else expect(screen.queryByRole('alert')).toBeNull();
  });
});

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
    expect(lastStageProps().scaleX as number).toBeGreaterThan(1);
  });

  it('панорамирует двумя пальцами без ctrlKey и не меняет масштаб', () => {
    renderMap();
    wheel({ deltaY: -10, ctrlKey: true });
    const before = lastStageProps() as { scaleX: number; y: number };

    wheel({ deltaX: 0, deltaY: 30 });

    const after = lastStageProps() as { scaleX: number; y: number };
    expect(after.scaleX).toBe(before.scaleX);
    // Палец вниз (deltaY > 0) сдвигает карту вверх: Y уменьшается.
    expect(after.y).toBeLessThan(before.y);
  });

  it('панорамирует по горизонтали при deltaX', () => {
    renderMap();
    const before = lastStageProps() as { scaleX: number; x: number };

    wheel({ deltaX: -30, deltaY: 0 });

    const after = lastStageProps() as { scaleX: number; x: number };
    expect(after.scaleX).toBe(before.scaleX);
    // Палец влево (deltaX < 0) сдвигает карту вправо: X увеличивается.
    expect(after.x).toBeGreaterThan(before.x);
  });

  it('не даёт Konva тянуть карту левой кнопкой', () => {
    renderMap();

    expect(lastStageProps().draggable).toBe(false);
  });
});

describe('WarehouseMap mouse', () => {
  it.each([
    ['Препятствие', 'obstacles'],
    ['Станция', 'stations'],
    ['Робот', 'robots'],
  ] as const)(
    'инструмент «%s» добавляет объект кликом только в свободную клетку',
    (label, list) => {
      function Draft() {
        const map = warehouseMapStore.useStore((s) => s.map);
        return (
          <>
            <WarehouseMapToolbar />
            <WarehouseMap map={map} />
            <output>{JSON.stringify(map[list])}</output>
          </>
        );
      }
      renderWithProviders(
        <WarehouseMapProvider map={validWarehouseMap}>
          <Draft />
        </WarehouseMapProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: label }));
      wheel({ deltaY: -10, ctrlKey: true });
      wheel({ deltaX: 35, deltaY: -10 });
      const stage = lastStageProps() as { x: number; y: number; scaleX: number };
      const point = {
        clientX: stage.x + 2.5 * CELL * stage.scaleX,
        clientY: stage.y + 1.5 * CELL * stage.scaleX,
      };
      mouse('onClick', { ...point, button: 2 });
      expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual(validWarehouseMap[list]);
      mouse('onClick', { ...point, button: 0 });
      mouse('onClick', { ...point, button: 0 });
      expect(screen.getByRole('alert')).toHaveTextContent('Клетка занята');
      expect(JSON.parse(screen.getByRole('status').textContent!)).toEqual([
        ...validWarehouseMap[list],
        expect.objectContaining({ x: 2, y: 1 }),
      ]);
    },
  );
  beforeEach(() => {
    mocks.stage.mockClear();
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('правая кнопка тянет карту', () => {
    renderMap();
    const start = lastStageProps() as { x: number; y: number };

    mouse('onMouseDown', { button: 2, clientX: 100, clientY: 100 });
    windowMouse('mousemove', { clientX: 130, clientY: 90 });

    const moved = lastStageProps() as { x: number; y: number };
    expect(moved.x).toBe(start.x + 30);
    expect(moved.y).toBe(start.y - 10);
  });

  it('перетаскивание правой кнопкой останавливается на mouseup', () => {
    renderMap();

    mouse('onMouseDown', { button: 2, clientX: 100, clientY: 100 });
    windowMouse('mouseup', {});
    const afterUp = lastStageProps() as { x: number; y: number };
    windowMouse('mousemove', { clientX: 200, clientY: 200 });

    const later = lastStageProps() as { x: number; y: number };
    expect(later.x).toBe(afterUp.x);
    expect(later.y).toBe(afterUp.y);
  });

  it('левая кнопка не двигает карту при движении мыши', () => {
    renderMap();
    const start = lastStageProps() as { x: number; y: number };

    mouse('onMouseDown', { button: 0, clientX: 100, clientY: 100 });
    windowMouse('mousemove', { clientX: 200, clientY: 200 });

    const after = lastStageProps() as { x: number; y: number };
    expect(after.x).toBe(start.x);
    expect(after.y).toBe(start.y);
  });

  it('отключает системное контекстное меню на холсте', () => {
    renderMap();
    const preventDefault = vi.fn();

    act(() => {
      (lastStageProps().onContextMenu as (e: unknown) => void)({
        evt: { preventDefault },
      });
    });

    expect(preventDefault).toHaveBeenCalled();
  });
});
