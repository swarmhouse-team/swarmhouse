import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TextLink } from './text-link';

describe('TextLink', () => {
  it('renders an anchor with href', () => {
    render(<TextLink href="#features">Возможности</TextLink>);

    expect(screen.getByRole('link', { name: 'Возможности' })).toHaveAttribute('href', '#features');
  });

  it('renders its child when asChild is enabled', () => {
    render(
      <TextLink asChild>
        <button type="button">Склады</button>
      </TextLink>,
    );

    expect(screen.getByRole('button', { name: 'Склады' })).toHaveClass('text-primary', 'underline');
  });

  it('applies the selected variant classes', () => {
    render(
      <TextLink href="#features" variant="muted">
        Навигация
      </TextLink>,
    );

    expect(screen.getByRole('link', { name: 'Навигация' })).toHaveClass(
      'text-muted-foreground',
      'hover:text-foreground',
    );
  });

  it('merges className and includes visible keyboard focus styles', () => {
    render(
      <TextLink href="#features" className="mt-4">
        Возможности
      </TextLink>,
    );

    expect(screen.getByRole('link', { name: 'Возможности' })).toHaveClass(
      'mt-4',
      'focus-visible:ring-[3px]',
      'focus-visible:ring-ring/50',
    );
  });
});
