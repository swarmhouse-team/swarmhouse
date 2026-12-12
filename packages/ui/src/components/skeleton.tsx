import { cva, type VariantProps } from 'class-variance-authority';
import { createElement, type ComponentProps } from 'react';

import { cn } from '../lib/cn';

const skeletonVariants = cva('bg-muted', {
  variants: {
    variant: {
      rounded: 'rounded',
      square: 'rounded-none',
      circle: 'rounded-full',
    },
    animated: {
      true: 'motion-safe:animate-pulse',
      false: null,
    },
  },
  defaultVariants: {
    variant: 'rounded',
    animated: true,
  },
});

type SkeletonElement = 'div' | 'span' | 'p' | 'li';

export type SkeletonProps<T extends SkeletonElement = 'div'> = ComponentProps<T> &
  VariantProps<typeof skeletonVariants> & { as?: T };

export function Skeleton<T extends SkeletonElement = 'div'>({
  as,
  className,
  variant,
  animated,
  ...props
}: SkeletonProps<T>) {
  return createElement(as ?? 'div', {
    ...props,
    'aria-hidden': true,
    'data-slot': 'skeleton',
    className: cn(
      skeletonVariants({ variant, animated }),
      as === 'span' && 'inline-block',
      className,
    ),
  });
}

export type SkeletonTextProps<T extends SkeletonElement = 'div'> = ComponentProps<T> & {
  as?: T;
  lines?: number;
  animated?: boolean;
};

export function SkeletonText<T extends SkeletonElement = 'div'>({
  as,
  className,
  lines = 2,
  animated = true,
  ...props
}: SkeletonTextProps<T>) {
  return createElement(
    as ?? 'div',
    {
      ...props,
      'aria-hidden': true,
      'data-slot': 'skeleton-text',
      className: cn('grid gap-1.5', animated && 'motion-safe:animate-pulse', className),
    },
    Array.from({ length: lines }, (_, index) => (
      <Skeleton as="span" key={index} animated={false} className="h-3 w-full not-only:last:w-3/4" />
    )),
  );
}
