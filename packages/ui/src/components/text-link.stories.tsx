import type { Meta, StoryObj } from '@storybook/react';

import { TextLink } from './text-link';

const meta = {
  title: 'TextLink',
  component: TextLink,
  args: { href: '#features', children: 'Возможности' },
  argTypes: { variant: { control: 'inline-radio', options: ['default', 'muted'] } },
} satisfies Meta<typeof TextLink>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Muted: Story = { args: { variant: 'muted' } };

export const InText: Story = {
  render: (args) => (
    <p className="text-sm">
      Подробнее — в разделе <TextLink {...args} />.
    </p>
  ),
};

/** В приложении через asChild оборачивают Link из `@/shared/i18n`. */
export const AsChild: Story = {
  args: {
    asChild: true,
    children: (
      <a href="#how-it-works" target="_self">
        Как это работает
      </a>
    ),
  },
};
