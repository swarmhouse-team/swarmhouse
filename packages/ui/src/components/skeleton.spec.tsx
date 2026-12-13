import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Skeleton, SkeletonText } from './skeleton';

describe('Skeleton', () => {
  it('is decorative and animates by default when motion is allowed', () => {
    render(<Skeleton data-testid="skeleton" className="size-10" />);

    const skeleton = screen.getByTestId('skeleton');

    expect(skeleton.tagName).toBe('DIV');
    expect(skeleton).toHaveAttribute('aria-hidden', 'true');
    expect(skeleton).toHaveClass('bg-muted', 'rounded', 'motion-safe:animate-pulse', 'size-10');
  });

  it.each([
    ['square', 'rounded-none'],
    ['circle', 'rounded-full'],
  ] as const)('supports the %s variant', (variant, className) => {
    render(<Skeleton data-testid="skeleton" variant={variant} />);

    expect(screen.getByTestId('skeleton')).toHaveClass(className);
  });

  it('can disable animation', () => {
    render(<Skeleton data-testid="skeleton" animated={false} />);

    expect(screen.getByTestId('skeleton')).not.toHaveClass('motion-safe:animate-pulse');
  });

  it('can render a span that accepts dimensions', () => {
    render(<Skeleton as="span" data-testid="skeleton" className="size-9" />);

    const skeleton = screen.getByTestId('skeleton');

    expect(skeleton.tagName).toBe('SPAN');
    expect(skeleton).toHaveClass('inline-block', 'size-9');
  });

  it('can render a list item with its native attributes', () => {
    render(
      <ol>
        <Skeleton as="li" value={2} data-testid="skeleton" />
      </ol>,
    );

    const skeleton = screen.getByTestId('skeleton');

    expect(skeleton.tagName).toBe('LI');
    expect(skeleton).toHaveAttribute('value', '2');
  });
});

describe('SkeletonText', () => {
  it('renders two decorative lines and animates them as a group by default', () => {
    render(<SkeletonText data-testid="skeleton-text" />);

    const skeletonText = screen.getByTestId('skeleton-text');

    expect(skeletonText.tagName).toBe('DIV');
    expect(skeletonText).toHaveAttribute('aria-hidden', 'true');
    expect(skeletonText).toHaveClass('motion-safe:animate-pulse');
    expect(skeletonText.children).toHaveLength(2);
    for (const line of skeletonText.children) {
      expect(line).toHaveAttribute('data-slot', 'skeleton');
      expect(line).not.toHaveClass('motion-safe:animate-pulse');
    }
  });

  it('supports a custom line count without animation', () => {
    render(<SkeletonText data-testid="skeleton-text" lines={3} animated={false} />);

    const skeletonText = screen.getByTestId('skeleton-text');

    expect(skeletonText.children).toHaveLength(3);
    expect(skeletonText).not.toHaveClass('motion-safe:animate-pulse');
  });

  it('renders only spans inside a paragraph', () => {
    render(<SkeletonText as="p" lines={3} data-testid="skeleton-text" />);

    const skeletonText = screen.getByTestId('skeleton-text');

    expect(skeletonText.tagName).toBe('P');
    expect(Array.from(skeletonText.children, (line) => line.tagName)).toEqual([
      'SPAN',
      'SPAN',
      'SPAN',
    ]);
  });
});
