import type { Meta, StoryObj } from '@storybook/react';

import { Spinner } from './spinner';

const meta = {
  title: 'Spinner',
  component: Spinner,
} satisfies Meta<typeof Spinner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Spinner className="size-4 border-2" />
      <Spinner />
      <Spinner className="size-12 border-4" />
    </div>
  ),
};

/** Спиннер декоративный (`aria-hidden`): статус для скринридера задаёт обёртка. */
export const WithStatus: Story = {
  render: () => (
    <div role="status" className="flex items-center gap-3 text-sm">
      <Spinner className="size-5 border-2" />
      Загружаем склады…
    </div>
  ),
};
