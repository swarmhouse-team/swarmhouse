import type { Meta, StoryObj } from '@storybook/react';

import { Input } from './input';
import { Label } from './label';

const meta = {
  title: 'Label',
  component: Label,
  args: { children: 'Название склада', htmlFor: 'label-input' },
  render: (args) => (
    <div className="grid max-w-sm gap-2">
      <Label {...args} />
      <Input id="label-input" className="peer" />
    </div>
  ),
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Подпись после disabled-поля с классом `peer` становится приглушённой. */
export const DisabledPeer: Story = {
  render: (args) => (
    <div className="flex items-center gap-2">
      <input id="label-checkbox" type="checkbox" className="peer" disabled />
      <Label {...args} htmlFor="label-checkbox">
        Недоступная опция
      </Label>
    </div>
  ),
};
