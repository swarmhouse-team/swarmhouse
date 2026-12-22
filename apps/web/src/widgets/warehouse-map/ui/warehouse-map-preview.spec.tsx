import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validWarehouseMap } from '@robots/shared';

import { WarehouseMapPreview } from './warehouse-map-preview';

const mocks = vi.hoisted(() => ({
  stage: vi.fn(),
  layer: vi.fn(),
}));

vi.mock('react-konva', () => ({
  Stage: (props: { children?: ReactNode }) => {
    mocks.stage(props);
    return <div data-testid="stage">{props.children}</div>;
  },
  Layer: (props: { children?: ReactNode }) => {
    mocks.layer(props);
    return <div data-testid="layer">{props.children}</div>;
  },
  Rect: () => null,
  Circle: () => null,
  Image: () => null,
  Text: () => null,
}));

type ResizeCallback = (entries: { contentRect: { width: number; height: number } }[]) => void;
type IntersectionCallback = (entries: { isIntersecting: boolean }[]) => void;

let resizeCallback: ResizeCallback | null = null;
let intersectionCallback: IntersectionCallback | null = null;

class ResizeObserverMock {
  constructor(callback: ResizeCallback) {
    resizeCallback = callback;
  }
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();
}

class IntersectionObserverMock {
  constructor(callback: IntersectionCallback) {
    intersectionCallback = callback;
  }
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();
}

/** Задаёт размер контейнера и пересечение с областью просмотра. */
const showPreview = () => {
  act(() => {
    resizeCallback?.([{ contentRect: { width: 320, height: 240 } }]);
    intersectionCallback?.([{ isIntersecting: true }]);
  });
};

const lastStageProps = () => mocks.stage.mock.calls.at(-1)?.[0] as Record<string, unknown>;

describe('WarehouseMapPreview', () => {
  beforeEach(() => {
    resizeCallback = null;
    intersectionCallback = null;
    mocks.stage.mockClear();
    mocks.layer.mockClear();
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    vi.stubGlobal('IntersectionObserver', IntersectionObserverMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('не рисует карту, пока превью не попало в зону видимости', () => {
    const { queryByTestId } = render(<WarehouseMapPreview map={validWarehouseMap} />);

    act(() => {
      resizeCallback?.([{ contentRect: { width: 320, height: 240 } }]);
      intersectionCallback?.([{ isIntersecting: false }]);
    });

    expect(queryByTestId('stage')).toBeNull();
  });

  it('рисует карту без обработчиков событий после пересечения', () => {
    const { getByTestId } = render(<WarehouseMapPreview map={validWarehouseMap} />);

    showPreview();

    expect(getByTestId('stage')).toBeInTheDocument();
    expect(lastStageProps()).toMatchObject({ listening: false, width: 320, height: 240 });
    expect(lastStageProps().onWheel).toBeUndefined();
    expect(lastStageProps().onMouseDown).toBeUndefined();
    expect(lastStageProps().onClick).toBeUndefined();
    expect(lastStageProps().draggable).toBeUndefined();
  });

  it('рисует единственный слой без приёма событий', () => {
    render(<WarehouseMapPreview map={validWarehouseMap} />);

    showPreview();

    expect(mocks.layer).toHaveBeenCalled();
    mocks.layer.mock.calls.forEach(([props]) => {
      expect(props).toMatchObject({ listening: false });
    });
  });

  it('не перерисовывается, если родитель перерисовался с той же картой', () => {
    const { rerender } = render(<WarehouseMapPreview map={validWarehouseMap} />);
    showPreview();
    const rendersBefore = mocks.stage.mock.calls.length;

    rerender(<WarehouseMapPreview map={validWarehouseMap} />);

    expect(mocks.stage).toHaveBeenCalledTimes(rendersBefore);
  });
});
