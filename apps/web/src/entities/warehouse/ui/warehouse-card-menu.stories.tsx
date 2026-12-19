import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect, fn, screen } from 'storybook/test';

import { WarehouseCardMenu } from './warehouse-card-menu';

const meta = {
  title: 'Entities/Warehouse/WarehouseCardMenu',
  component: WarehouseCardMenu,
  args: { warehouseName: 'Центральный склад', onSettings: fn(), onDelete: fn() },
  // Кнопка видна только при наведении на карточку (group-hover); в истории — всегда.
  decorators: [
    (Story) => (
      <div className="group">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof WarehouseCardMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SelectDelete: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Центральный склад/ }));
    const items = await screen.findAllByRole('menuitem');
    await userEvent.click(items[1]!);
    await expect(args.onDelete).toHaveBeenCalledOnce();
    await expect(args.onSettings).not.toHaveBeenCalled();
  },
};
