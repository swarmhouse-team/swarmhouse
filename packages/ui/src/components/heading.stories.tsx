import type { Meta, StoryObj } from '@storybook/react';

import { Heading, type HeadingLevel, type HeadingSize } from './heading';

const levels: HeadingLevel[] = [1, 2, 3, 4, 5, 6];
const sizes: HeadingSize[] = ['2xl', 'xl', 'lg', 'md', 'sm', 'base', 'xs'];

const meta = {
  title: 'Heading',
  component: Heading,
  args: { level: 1, children: 'Склады' },
  argTypes: {
    level: { control: 'inline-radio', options: levels },
    size: { control: 'select', options: sizes },
  },
} satisfies Meta<typeof Heading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Размер по умолчанию зависит от уровня. */
export const Levels: Story = {
  render: () => (
    <div className="space-y-4">
      {levels.map((level) => (
        <Heading key={level} level={level}>
          Заголовок h{level}
        </Heading>
      ))}
    </div>
  ),
};

/** Размер задаётся независимо от семантики. */
export const Sizes: Story = {
  render: () => (
    <div className="space-y-4">
      {sizes.map((size) => (
        <Heading key={size} level={2} size={size}>
          h2, size {size}
        </Heading>
      ))}
    </div>
  ),
};
