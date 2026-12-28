import type { Meta, StoryObj } from '@storybook/react';

import { Separator } from './separator';

const meta = {
  title: 'Separator',
  component: Separator,
  argTypes: { orientation: { control: 'inline-radio', options: ['horizontal', 'vertical'] } },
} satisfies Meta<typeof Separator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {
  render: (args) => (
    <div className="max-w-sm space-y-3 text-sm">
      <p>Карта склада</p>
      <Separator {...args} />
      <p>Задания</p>
    </div>
  ),
};

export const Vertical: Story = {
  args: { orientation: 'vertical' },
  render: (args) => (
    <div className="flex h-6 items-center gap-3 text-sm">
      <span>Выбор</span>
      <Separator {...args} />
      <span>Препятствие</span>
      <Separator {...args} />
      <span>Станция</span>
    </div>
  ),
};
