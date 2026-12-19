import type { Meta, StoryObj } from '@storybook/react';

import { Icon, type IconName } from './icon';

const names: IconName[] = [
  'arrowLeft',
  'check',
  'chevronDown',
  'chevronUp',
  'redo',
  'undo',
  'ellipsis',
  'maximize',
  'minus',
  'plus',
  'eraser',
  'obstacle',
  'robot',
  'select',
  'station',
  'x',
];

const meta = {
  title: 'Icon',
  component: Icon,
  args: { name: 'robot' },
  argTypes: { name: { control: 'select', options: names } },
} satisfies Meta<typeof Icon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Large: Story = { args: { className: 'size-8 text-primary' } };

export const Gallery: Story = {
  render: () => (
    <div className="grid grid-cols-4 gap-4 sm:grid-cols-8">
      {names.map((name) => (
        <div key={name} className="flex flex-col items-center gap-2 rounded-md border p-3">
          <Icon name={name} className="size-6" />
          <span className="text-xs text-muted-foreground">{name}</span>
        </div>
      ))}
    </div>
  ),
};
