import type { Meta, StoryObj } from '@storybook/react';

import { Text } from './text';

const meta = {
  title: 'Text',
  component: Text,
  args: { children: 'Роботы доставляют грузы между станциями.' },
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'muted', 'lead', 'destructive', 'subtle'],
    },
    size: { control: 'inline-radio', options: ['xs', 'sm', 'base', 'lg'] },
    weight: { control: 'inline-radio', options: ['normal', 'medium', 'semibold'] },
    as: { control: 'inline-radio', options: ['p', 'span', 'div', 'li'] },
  },
} satisfies Meta<typeof Text>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: (args) => (
    <div className="space-y-2">
      <Text {...args}>default</Text>
      <Text {...args} variant="muted">
        muted
      </Text>
      <Text {...args} variant="lead">
        lead — вводный абзац под заголовком
      </Text>
      <Text {...args} variant="subtle">
        subtle
      </Text>
      <Text {...args} variant="destructive">
        destructive — текст ошибки
      </Text>
    </div>
  ),
};

export const Sizes: Story = {
  render: (args) => (
    <div className="space-y-2">
      <Text {...args} size="xs">
        xs
      </Text>
      <Text {...args} size="sm">
        sm
      </Text>
      <Text {...args}>base</Text>
      <Text {...args} size="lg">
        lg
      </Text>
    </div>
  ),
};

export const Weights: Story = {
  render: (args) => (
    <div className="space-y-2">
      <Text {...args}>normal</Text>
      <Text {...args} weight="medium">
        medium
      </Text>
      <Text {...args} weight="semibold">
        semibold
      </Text>
    </div>
  ),
};

export const AsSpan: Story = { args: { as: 'span', variant: 'muted', size: 'sm' } };
