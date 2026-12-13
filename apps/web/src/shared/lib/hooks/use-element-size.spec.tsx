import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useElementSize } from './use-element-size';

type ResizeEntry = { contentRect: { width: number; height: number } };
type ResizeCallback = (entries: ResizeEntry[]) => void;

let resizeCallback: ResizeCallback | null = null;
const observe = vi.fn();
const disconnect = vi.fn();

class ResizeObserverMock {
  constructor(callback: ResizeCallback) {
    resizeCallback = callback;
  }
  observe = observe;
  disconnect = disconnect;
  unobserve = vi.fn();
}

const Probe = () => {
  const [ref, size] = useElementSize<HTMLDivElement>();
  return <div ref={ref} data-testid="probe" data-width={size.width} data-height={size.height} />;
};

describe('useElementSize', () => {
  beforeEach(() => {
    resizeCallback = null;
    observe.mockClear();
    disconnect.mockClear();
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('подписывается на элемент и обновляет ширину и высоту из ResizeObserver', () => {
    const { getByTestId } = render(<Probe />);
    const probe = getByTestId('probe');

    expect(observe).toHaveBeenCalledWith(probe);

    act(() => {
      resizeCallback?.([{ contentRect: { width: 300, height: 200 } }]);
    });

    expect(probe).toHaveAttribute('data-width', '300');
    expect(probe).toHaveAttribute('data-height', '200');
  });

  it('отписывается от ResizeObserver при размонтировании', () => {
    const { unmount } = render(<Probe />);

    unmount();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
