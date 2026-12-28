import type { Meta, StoryObj } from '@storybook/nextjs';
import { http, HttpResponse } from 'msw';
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
};

/** Ответ `GET /api/warehouses/:id/members`: участники и ожидающие приглашения. */
const membersResponse = {
  members: [
    {
      userId: '11111111-1111-4111-8111-111111111111',
      name: 'Игорь Петров',
      email: 'owner@example.com',
      role: 'owner',
    },
    {
      userId: '22222222-2222-4222-8222-222222222222',
      name: 'Анна Смирнова',
      email: 'anna@example.com',
      role: 'observer',
    },
  ],
  invitations: [
    {
      invitationId: '33333333-3333-4333-8333-333333333333',
      email: 'guest@example.com',
      role: 'observer',
      status: 'pending',
    },
  ],
};

const membersHandler = http.get(`*/api/warehouses/${warehouse.warehouseId}/members`, () =>
  HttpResponse.json(membersResponse),
);

const meta = {
  title: 'Features/WarehouseSettings/WarehouseSettingsDialog',
  component: WarehouseSettingsDialog,
  args: {
    warehouse,
    open: true,
    onOpenChange: fn(),
    onSave: fn(async () => undefined),
  },
  parameters: {
    msw: [membersHandler],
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

/** Ошибка загрузки участников: вкладка показывает alert с повтором. */
export const UsersLoadError: Story = {
  parameters: {
    msw: [
      http.get(`*/api/warehouses/${warehouse.warehouseId}/members`, () =>
        HttpResponse.json({ code: 'INTERNAL_ERROR', message: 'boom' }, { status: 500 }),
      ),
    ],
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole('tab', { name: /Пользователи/ }));
    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(alert).toHaveTextContent('Не удалось загрузить участников'));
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
