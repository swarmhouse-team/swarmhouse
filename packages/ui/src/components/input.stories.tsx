import type { Meta, StoryObj } from '@storybook/react';
import { expect } from 'storybook/test';

import { Input } from './input';
import { Label } from './label';

const meta = {
  title: 'Input',
  component: Input,
  args: { placeholder: 'Название склада', 'aria-label': 'Название склада' },
  argTypes: {
    type: { control: 'select', options: ['text', 'email', 'password', 'number', 'search', 'file'] },
  },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole('textbox');
    await userEvent.type(input, 'Северный склад');
    await expect(input).toHaveValue('Северный склад');
  },
};

export const WithValue: Story = { args: { defaultValue: 'Центральный склад' } };

export const WithLabel: Story = {
  args: {
    'aria-label': undefined,
    id: 'input-email',
    type: 'email',
    placeholder: 'you@example.com',
  },
  render: (args) => (
    <div className="grid gap-2">
      <Label htmlFor="input-email">Email</Label>
      <Input {...args} />
    </div>
  ),
};

export const Password: Story = { args: { type: 'password', defaultValue: 'secret-password' } };

export const Disabled: Story = { args: { disabled: true, defaultValue: 'Нельзя изменить' } };

export const Invalid: Story = { args: { 'aria-invalid': true, defaultValue: '??' } };

export const File: Story = { args: { type: 'file', 'aria-label': 'Файл карты' } };
