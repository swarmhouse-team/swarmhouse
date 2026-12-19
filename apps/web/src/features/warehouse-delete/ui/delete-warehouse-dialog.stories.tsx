import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect, fireEvent, fn, screen, waitFor } from 'storybook/test';

import type { Warehouse } from '@/entities/warehouse';

import { DeleteWarehouseDialog } from './delete-warehouse-dialog';

const warehouse: Warehouse = {
  warehouseId: '11111111-1111-4111-8111-111111111111',
  name: 'Центральный склад',
  createdAt: null,
  updatedAt: null,
  role: 'owner',
};

const meta = {
  title: 'Features/WarehouseDelete/DeleteWarehouseDialog',
  component: DeleteWarehouseDialog,
  args: {
    warehouse,
    open: true,
    isDeleting: false,
    onOpenChange: fn(),
    onConfirm: fn(async () => undefined),
  },
} satisfies Meta<typeof DeleteWarehouseDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async () => {
    await expect(await screen.findByRole('button', { name: 'Удалить склад' })).toBeDisabled();
  },
};

/** Кнопка удаления активна, только когда название введено точно. */
export const Confirm: Story = {
  play: async ({ args, userEvent }) => {
    const input = await screen.findByRole('textbox');
    // userEvent.type не обновляет контролируемые поля React 19 в Storybook — вводим через change.
    fireEvent.change(input, { target: { value: warehouse.name } });
    const submit = screen.getByRole('button', { name: 'Удалить склад' });
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);
    await waitFor(() => expect(args.onConfirm).toHaveBeenCalledWith(warehouse.warehouseId));
  },
};

export const Deleting: Story = { args: { isDeleting: true } };
