import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect, fn } from 'storybook/test';

import { NewWarehouseCard } from './new-warehouse-card';

const meta = {
  title: 'Entities/Warehouse/NewWarehouseCard',
  component: NewWarehouseCard,
  args: { onClick: fn() },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NewWarehouseCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Новый склад/ }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
