import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect, fireEvent, fn, screen, waitFor } from 'storybook/test';

import { CreateWarehouseDialog } from './create-warehouse-dialog';

const meta = {
  title: 'Features/WarehouseCreate/CreateWarehouseDialog',
  component: CreateWarehouseDialog,
  args: {
    open: true,
    onOpenChange: fn(),
    onCreate: fn(async (_name: string): Promise<void> => undefined),
  },
} satisfies Meta<typeof CreateWarehouseDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Create: Story = {
  play: async ({ args, userEvent }) => {
    const submit = await screen.findByRole('button', { name: 'Создать склад' });
    await expect(submit).toBeDisabled();
    // userEvent.type не обновляет контролируемые поля React 19 в Storybook — вводим через change.
    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Северный склад' } });
    // Кнопка включается после асинхронной валидации zod-схемой.
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);
    await waitFor(() => expect(args.onCreate).toHaveBeenCalledWith('Северный склад'));
  },
};

/** Пока идёт запрос, кнопки заблокированы. */
export const Submitting: Story = {
  args: { onCreate: fn((_name: string) => new Promise<void>(() => undefined)) },
  play: async ({ userEvent }) => {
    fireEvent.change(await screen.findByLabelText('Название'), {
      target: { value: 'Северный склад' },
    });
    const submit = screen.getByRole('button', { name: 'Создать склад' });
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);
    await waitFor(() => expect(submit).toBeDisabled());
    await expect(screen.getByRole('button', { name: 'Отмена' })).toBeDisabled();
  },
};
