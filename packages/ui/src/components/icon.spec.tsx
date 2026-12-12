import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Icon } from './icon';

describe('Icon', () => {
  it('renders an icon from the registry', () => {
    render(<Icon name="x" data-testid="icon" className="size-5" />);

    expect(screen.getByTestId('icon')).toHaveClass('size-5');
    expect(screen.getByTestId('icon')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each([
    'arrowLeft',
    'undo',
    'redo',
    'maximize',
    'minus',
    'plus',
    'select',
    'obstacle',
    'station',
    'robot',
    'eraser',
  ] as const)('renders the %s icon', (name) => {
    const { container, unmount } = render(<Icon name={name} />);

    expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 24 24');
    expect(container.querySelector('svg')?.childElementCount).toBeGreaterThan(0);

    unmount();
  });
});
