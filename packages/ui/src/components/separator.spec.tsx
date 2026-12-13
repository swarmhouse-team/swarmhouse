import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Separator } from './separator';

describe('Separator', () => {
  it('renders a decorative horizontal line with theme border color by default', () => {
    render(<Separator data-testid="separator" />);

    expect(screen.getByTestId('separator')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('separator')).toHaveClass('h-px', 'w-full', 'bg-border');
  });

  it('supports vertical orientation and merges className', () => {
    render(<Separator data-testid="separator" orientation="vertical" className="mx-1" />);

    expect(screen.getByTestId('separator')).toHaveClass('w-px', 'self-stretch', 'mx-1');
    expect(screen.getByTestId('separator')).toHaveAttribute('data-orientation', 'vertical');
  });
});
