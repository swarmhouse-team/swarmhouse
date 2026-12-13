import type { ComponentProps } from 'react';

import { cn } from '../lib/cn';

export type SeparatorOrientation = 'horizontal' | 'vertical';

const orientationClasses: Record<SeparatorOrientation, string> = {
  horizontal: 'h-px w-full',
  vertical: 'w-px self-stretch',
};

export interface SeparatorProps extends ComponentProps<'span'> {
  orientation?: SeparatorOrientation;
}

/** Декоративный разделитель. Цвет берётся из токена `border` темы. */
export function Separator(props: SeparatorProps) {
  const { orientation = 'horizontal', className, ...otherProps } = props;

  return (
    <span
      data-slot="separator"
      data-orientation={orientation}
      aria-hidden="true"
      className={cn('shrink-0 bg-border', orientationClasses[orientation], className)}
      {...otherProps}
    />
  );
}
