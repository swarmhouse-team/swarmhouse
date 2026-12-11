import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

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

export type SkeletonProps = ComponentProps<'div'> & VariantProps<typeof skeletonVariants>;

export function Skeleton({ className, variant, animated, ...props }: SkeletonProps) {
  return (
    <div
      {...props}
      aria-hidden="true"
      data-slot="skeleton"
      className={cn(skeletonVariants({ variant, animated }), className)}
    />
  );
}

export type SkeletonTextProps = ComponentProps<'div'> & {
  lines?: number;
  animated?: boolean;
};

export function SkeletonText({
  className,
  lines = 2,
  animated = true,
  ...props
}: SkeletonTextProps) {
  return (
    <div
      {...props}
      aria-hidden="true"
      data-slot="skeleton-text"
      className={cn('grid gap-1.5', animated && 'motion-safe:animate-pulse', className)}
    >
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} animated={false} className="h-3 w-full not-only:last:w-3/4" />
      ))}
    </div>
  );
}
