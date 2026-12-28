import type { Meta, StoryObj } from '@storybook/react';

import { Skeleton, SkeletonText } from './skeleton';

const meta = {
  title: 'Skeleton',
  component: Skeleton,
  subcomponents: { SkeletonText },
  args: { className: 'h-24 w-64' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['rounded', 'square', 'circle'] },
    animated: { control: 'boolean' },
  },
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Skeleton className="size-16" />
      <Skeleton variant="square" className="size-16" />
      <Skeleton variant="circle" className="size-16" />
    </div>
  ),
};

export const Static: Story = { args: { animated: false } };

export const Text: Story = {
  render: () => (
    <div className="grid max-w-sm gap-6">
      <SkeletonText />
      <SkeletonText lines={4} />
      <SkeletonText lines={1} animated={false} />
    </div>
  ),
};

/** Пример составного плейсхолдера карточки. */
export const CardPlaceholder: Story = {
  render: () => (
    <div className="grid max-w-sm gap-4 rounded-xl border p-6">
      <Skeleton className="aspect-video w-full" />
      <div className="flex items-center gap-3">
        <Skeleton variant="circle" className="size-9" />
        <SkeletonText className="flex-1" />
      </div>
    </div>
  ),
};
