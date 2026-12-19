import type { Meta, StoryObj } from '@storybook/nextjs';
import { delay, http, HttpResponse } from 'msw';
import { expect } from 'storybook/test';

import { WarehousesPage } from './warehouses-page';

const items = [
  {
    warehouseId: '11111111-1111-4111-8111-111111111111',
    name: 'Центральный склад',
    createdAt: null,
    updatedAt: null,
    myRole: 'owner',
  },
  {
    warehouseId: '22222222-2222-4222-8222-222222222222',
    name: 'Северный склад',
    createdAt: null,
    updatedAt: null,
    myRole: 'owner',
  },
  {
    warehouseId: '33333333-3333-4333-8333-333333333333',
    name: 'Склад партнёра',
    createdAt: null,
    updatedAt: null,
    myRole: 'observer',
  },
];

const me = { id: 'u1', email: 'owner@example.com', name: 'Игорь Петров', createdAt: null };
const meHandler = http.get('*/api/auth/me', () => HttpResponse.json(me));
const listHandler = (list: typeof items) =>
  http.get('*/api/warehouses', () => HttpResponse.json({ items: list, total: list.length }));

const meta = {
  title: 'Pages/Warehouses',
  component: WarehousesPage,
  parameters: {
    layout: 'fullscreen',
    session: 'authenticated',
    msw: [meHandler, listHandler(items)],
  },
} satisfies Meta<typeof WarehousesPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Центральный склад')).toBeVisible();
  },
};

/** Фильтр берётся из `?filter=` в адресе. */
export const SharedWithMe: Story = {
  parameters: { nextjs: { navigation: { query: { filter: 'available' } } } },
};

export const Empty: Story = {
  parameters: { msw: [meHandler, listHandler([])] },
};

export const Loading: Story = {
  parameters: {
    msw: [
      meHandler,
      http.get('*/api/warehouses', async () => {
        await delay('infinite');
        return HttpResponse.json({ items: [], total: 0 });
      }),
    ],
  },
};

export const LoadError: Story = {
  parameters: {
    msw: [
      meHandler,
      http.get('*/api/warehouses', () =>
        HttpResponse.json({ code: 'FORBIDDEN', message: 'Forbidden' }, { status: 403 }),
      ),
    ],
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Не удалось загрузить склады.')).toBeVisible();
  },
};

export const CreateWarehouse: Story = {
  parameters: {
    msw: [
      meHandler,
      listHandler(items),
      http.post('*/api/warehouses', () =>
        HttpResponse.json(
          {
            warehouseId: '44444444-4444-4444-8444-444444444444',
            name: 'Новый склад',
            mapId: '55555555-5555-4555-8555-555555555555',
            version: 0,
          },
          { status: 201 },
        ),
      ),
    ],
  },
};
