import type { ComponentProps, ReactNode } from 'react';

import { cn } from '../lib/cn';

export type FlexJustify = 'start' | 'center' | 'end' | 'between';
export type FlexAlign = 'start' | 'center' | 'end' | 'stretch';
export type FlexDirection = 'row' | 'column';
export type FlexGap = '4' | '8';
export type FlexWrap = 'nowrap' | 'wrap';

const justifyClasses: Record<FlexJustify, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
};

const alignClasses: Record<FlexAlign, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
};

const directionClasses: Record<FlexDirection, string> = {
  row: 'flex-row',
  column: 'flex-col',
};

const wrapClasses: Record<FlexWrap, string> = {
  nowrap: 'flex-nowrap',
  wrap: 'flex-wrap',
};

const gapClasses: Record<FlexGap, string> = {
  '4': 'gap-4',
  '8': 'gap-8',
};

export interface FlexProps extends ComponentProps<'div'> {
  className?: string;
  children: ReactNode;
  justify?: FlexJustify;
  align?: FlexAlign;
  direction: FlexDirection;
  wrap?: FlexWrap;
  max?: boolean;
  gap?: FlexGap;
}

export function Flex(props: FlexProps) {
  const {
    className,
    children,
    justify = 'start',
    align = 'center',
    direction = 'row',
    wrap = 'nowrap',
    max,
    gap,
    ...otherProps
  } = props;

  return (
    <div
      className={cn(
        'flex',
        max && 'w-full',
        justifyClasses[justify],
        alignClasses[align],
        directionClasses[direction],
        wrapClasses[wrap],
        gap && gapClasses[gap],
        className,
      )}
      {...otherProps}
    >
      {children}
    </div>
  );
}

export type HStackProps = Omit<FlexProps, 'direction'>;

export function HStack(props: HStackProps) {
  return <Flex direction="row" {...props} />;
}

export type VStackProps = Omit<FlexProps, 'direction'>;

export function VStack(props: VStackProps) {
  const { align = 'stretch' } = props;
  return <Flex {...props} direction="column" align={align} />;
}
