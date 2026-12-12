import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Flex, HStack, VStack } from './flex';

describe('Flex', () => {
  it('applies direction, gap and default layout classes', () => {
    render(
      <Flex data-testid="flex" direction="column" gap="8">
        Контент
      </Flex>,
    );

    expect(screen.getByTestId('flex')).toHaveClass(
      'flex',
      'flex-col',
      'gap-8',
      'justify-start',
      'items-center',
      'flex-nowrap',
    );
  });

  it('adds wrap and full width when requested', () => {
    render(
      <Flex data-testid="flex" direction="row" wrap="wrap" max>
        Контент
      </Flex>,
    );

    expect(screen.getByTestId('flex')).toHaveClass('flex-wrap', 'w-full');
  });

  it('lets className override the default classes', () => {
    render(
      <Flex data-testid="flex" direction="row" justify="end" className="justify-center">
        Контент
      </Flex>,
    );

    expect(screen.getByTestId('flex')).toHaveClass('justify-center');
    expect(screen.getByTestId('flex')).not.toHaveClass('justify-end');
  });

  it('HStack lays children out in a row', () => {
    render(<HStack data-testid="stack">Контент</HStack>);

    expect(screen.getByTestId('stack')).toHaveClass('flex-row', 'items-center');
  });

  it('VStack lays children out in a column stretched across the width by default', () => {
    render(<VStack data-testid="stack">Контент</VStack>);

    expect(screen.getByTestId('stack')).toHaveClass('flex-col', 'items-stretch');
  });

  it('VStack accepts an explicit align override', () => {
    render(
      <VStack data-testid="stack" align="start">
        Контент
      </VStack>,
    );

    expect(screen.getByTestId('stack')).toHaveClass('items-start');
    expect(screen.getByTestId('stack')).not.toHaveClass('items-stretch');
  });
});
