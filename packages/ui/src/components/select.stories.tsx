import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen } from 'storybook/test';

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './select';

const meta = {
  title: 'Select',
  component: Select,
  subcomponents: {
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectGroup,
    SelectLabel,
    SelectItem,
    SelectSeparator,
  },
  args: { onValueChange: fn() },
  argTypes: { size: { control: 'inline-radio', options: ['default', 'sm'] } },
  render: (args) => (
    <Select {...args}>
      <SelectTrigger aria-label="Роль" className="w-48">
        <SelectValue placeholder="Выберите роль" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Роли</SelectLabel>
          <SelectItem value="owner">Владелец</SelectItem>
          <SelectItem value="observer">Наблюдатель</SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectItem value="admin" disabled>
          Администратор
        </SelectItem>
      </SelectContent>
    </Select>
  ),
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('combobox', { name: 'Роль' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Наблюдатель' }));
    await expect(args.onValueChange).toHaveBeenCalledWith('observer');
  },
};

export const WithValue: Story = { args: { defaultValue: 'owner' } };

export const Small: Story = { args: { size: 'sm', defaultValue: 'observer' } };

export const Disabled: Story = { args: { disabled: true, defaultValue: 'owner' } };

export const Open: Story = { args: { defaultOpen: true, defaultValue: 'owner' } };
