import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '../lib/cn';

export const textLinkVariants = cva(
  'rounded-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
  {
    variants: {
      variant: {
        default: 'text-primary underline underline-offset-4 hover:text-primary/80',
        muted: 'text-muted-foreground hover:text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type TextLinkProps = ComponentProps<'a'> &
  VariantProps<typeof textLinkVariants> & {
    /** Рендерит дочерний элемент, например next/link, с атрибутами и стилями ссылки. */
    asChild?: boolean;
  };

export function TextLink({ className, variant, asChild = false, ...props }: TextLinkProps) {
  const Comp = asChild ? Slot : 'a';

  return (
    <Comp
      data-slot="text-link"
      className={cn(textLinkVariants({ variant, className }))}
      {...props}
    />
  );
}
