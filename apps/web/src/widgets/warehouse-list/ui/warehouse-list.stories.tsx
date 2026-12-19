import type { Meta, StoryObj } from '@storybook/nextjs';
import { type ComponentProps, useState } from 'react';
import { expect, fireEvent, fn } from 'storybook/test';

import type { Warehouse } from '@/entities/warehouse';

import type { WarehouseFilter } from '../lib/filter-warehouses';
import { WarehouseList } from './warehouse-list';

const warehouses: Warehouse[] = [
  {
    warehouseId: '11111111-1111-4111-8111-111111111111',
    name: 'Центральный склад',
    createdAt: null,
    updatedAt: null,
    role: 'owner',
    mapSize: { width: 20, height: 12 },
    robotsCount: 3,
    stationsCount: 3,
    simulationStatus: 'running',
  },
  {
    warehouseId: '22222222-2222-4222-8222-222222222222',
    name: 'Северный склад',
    createdAt: null,
    updatedAt: null,
    role: 'owner',
    simulationStatus: 'paused',
  },
  {
    warehouseId: '33333333-3333-4333-8333-333333333333',
    name: 'Склад партнёра',
    createdAt: null,
    updatedAt: null,
    role: 'observer',
    simulationStatus: 'not_started',
  },
];

/** Фильтр контролируемый (в приложении он в адресе): в истории — в состоянии обёртки. */
function ControlledWarehouseList({
  activeFilter,
  onFilterChange,
  ...props
}: ComponentProps<typeof WarehouseList>) {
  const [filter, setFilter] = useState(activeFilter);
  const handleFilterChange = (nextFilter: WarehouseFilter) => {
    onFilterChange(nextFilter);
    setFilter(nextFilter);
  };

  return <WarehouseList {...props} activeFilter={filter} onFilterChange={handleFilterChange} />;
}

const meta = {
  title: 'Widgets/WarehouseList',
  component: WarehouseList,
  args: {
    warehouses,
    activeFilter: 'all',
    onFilterChange: fn(),
    onCreate: fn(),
    onSettings: fn(),
    onDelete: fn(),
  },
  argTypes: {
    activeFilter: { control: 'inline-radio', options: ['all', 'mine', 'available'] },
  },
  render: (args) => <ControlledWarehouseList key={args.activeFilter} {...args} />,
} satisfies Meta<typeof WarehouseList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const All: Story = {};

export const Mine: Story = { args: { activeFilter: 'mine' } };

export const Available: Story = { args: { activeFilter: 'available' } };

export const Empty: Story = { args: { warehouses: [] } };

export const Search: Story = {
  play: async ({ canvas }) => {
    // userEvent.type не обновляет контролируемые поля React 19 в Storybook — вводим через change.
    fireEvent.change(canvas.getByRole('searchbox'), { target: { value: 'северный' } });
    await expect(canvas.getByText('Северный склад')).toBeVisible();
    await expect(canvas.queryByText('Центральный склад')).not.toBeInTheDocument();
  },
};

export const NoResults: Story = {
  play: async ({ canvas }) => {
    fireEvent.change(canvas.getByRole('searchbox'), { target: { value: 'нет такого' } });
    await expect(await canvas.findByText('Ничего не найдено')).toBeVisible();
  },
};
