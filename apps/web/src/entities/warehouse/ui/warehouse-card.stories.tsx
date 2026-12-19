import type { Meta, StoryObj } from '@storybook/nextjs';
import { fn } from 'storybook/test';

import type { Warehouse } from '../model/warehouse';
import { WarehouseCard } from './warehouse-card';
import { WarehouseCardMenu } from './warehouse-card-menu';

const warehouse: Warehouse = {
  warehouseId: '11111111-1111-4111-8111-111111111111',
  name: 'Центральный склад',
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-12-01T12:30:00.000Z',
  role: 'owner',
  mapSize: { width: 20, height: 12 },
  robotsCount: 3,
  stationsCount: 3,
  simulationStatus: 'running',
};

const actions = (
  <WarehouseCardMenu warehouseName={warehouse.name} onSettings={fn()} onDelete={fn()} />
);

const meta = {
  title: 'Entities/Warehouse/WarehouseCard',
  component: WarehouseCard,
  args: { warehouse },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof WarehouseCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Owner: Story = { args: { actions } };

/** Наблюдателю меню действий не показывается, даже если его передали. */
export const Observer: Story = {
  args: {
    warehouse: { ...warehouse, role: 'observer', simulationStatus: 'paused' },
    actions,
  },
};

/** Сейчас API отдаёт только название и роль: остальное — «нет данных». */
export const WithoutStats: Story = {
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

export const LongName: Story = {
  args: {
    warehouse: {
      ...warehouse,
      name: 'Распределительный центр «Северо-Западный», корпус Б, секция хранения 4',
    },
    actions,
  },
};
