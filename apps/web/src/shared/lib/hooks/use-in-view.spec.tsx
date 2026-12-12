import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useInView } from './use-in-view';

type IntersectionCallback = (entries: { isIntersecting: boolean }[]) => void;

let intersectionCallback: IntersectionCallback | null = null;
const observe = vi.fn();
const disconnect = vi.fn();

class IntersectionObserverMock {
  constructor(callback: IntersectionCallback) {
    intersectionCallback = callback;
  }
  observe = observe;
  disconnect = disconnect;
  unobserve = vi.fn();
}

const Probe = () => {
  const [ref, inView] = useInView<HTMLDivElement>();
  return <div ref={ref} data-testid="probe" data-in-view={String(inView)} />;
};

describe('useInView', () => {
  beforeEach(() => {
    intersectionCallback = null;
    observe.mockClear();
    disconnect.mockClear();
    vi.stubGlobal('IntersectionObserver', IntersectionObserverMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('не отмечает элемент видимым, пока он не пересёкся с областью просмотра', () => {
    const { getByTestId } = render(<Probe />);

    expect(observe).toHaveBeenCalledWith(getByTestId('probe'));

    act(() => {
      intersectionCallback?.([{ isIntersecting: false }]);
    });

    expect(getByTestId('probe')).toHaveAttribute('data-in-view', 'false');
  });

  it('отмечает элемент видимым при пересечении и отключает наблюдение', () => {
    const { getByTestId } = render(<Probe />);

    act(() => {
      intersectionCallback?.([{ isIntersecting: true }]);
    });

    expect(getByTestId('probe')).toHaveAttribute('data-in-view', 'true');
    expect(disconnect).toHaveBeenCalled();
  });

  it('отписывается от IntersectionObserver при размонтировании', () => {
    const { unmount } = render(<Probe />);

    unmount();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
