import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect, fireEvent, fn, screen, waitFor } from 'storybook/test';

import type { Warehouse } from '@/entities/warehouse';

import { WarehouseSettingsDialog } from './warehouse-settings-dialog';

const warehouse: Warehouse = {
  warehouseId: '11111111-1111-4111-8111-111111111111',
  name: 'Центральный склад',
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-12-01T12:30:00.000Z',
  role: 'owner',
  mapSize: { width: 20, height: 12 },
  simulationStatus: 'running',
  members: [
    {
      id: 'u1',
      name: 'Игорь Петров',
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      isCurrentUser: true,
    },
    {
      id: 'u2',
      name: 'Анна Смирнова',
      email: 'anna@example.com',
      role: 'observer',
      status: 'active',
      isCurrentUser: false,
    },
    {
      id: 'u3',
      name: 'guest@example.com',
      email: 'guest@example.com',
      role: 'observer',
      status: 'pending',
      isCurrentUser: false,
    },
  ],
};

const meta = {
  title: 'Features/WarehouseSettings/WarehouseSettingsDialog',
  component: WarehouseSettingsDialog,
  args: {
    warehouse,
    open: true,
    onOpenChange: fn(),
    onSave: fn(async () => undefined),
    onMembersChange: fn(),
  },
} satisfies Meta<typeof WarehouseSettingsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const General: Story = {};

export const Rename: Story = {
  play: async ({ args, userEvent }) => {
    const input = await screen.findByDisplayValue(warehouse.name);
    // userEvent.type не обновляет контролируемые поля React 19 в Storybook — вводим через change.
    fireEvent.change(input, { target: { value: 'Северный склад' } });
    const save = screen.getByRole('button', { name: 'Сохранить' });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() =>
      expect(args.onSave).toHaveBeenCalledWith(warehouse.warehouseId, 'Северный склад'),
    );
  },
};

export const Users: Story = {
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole('tab', { name: /Пользователи/ }));
    const member = await screen.findByText('Анна Смирнова');
    await waitFor(() => expect(member).toBeVisible());
  },
};

/** Участников API пока не отдаёт: вкладка показывает заглушку. */
export const UsersUnavailable: Story = {
  args: { warehouse: { ...warehouse, members: undefined }, onMembersChange: undefined },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole('tab', { name: /Пользователи/ }));
    const placeholder = await screen.findByText('Данные об участниках пока недоступны.');
    await waitFor(() => expect(placeholder).toBeVisible());
  },
};

export const WithoutDetails: Story = {
  args: {
    warehouse: {
      warehouseId: warehouse.warehouseId,
      name: warehouse.name,
      createdAt: null,
      updatedAt: null,
      role: 'owner',
    },
  },
};
