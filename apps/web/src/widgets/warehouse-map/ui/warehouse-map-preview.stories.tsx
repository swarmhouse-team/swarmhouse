import type { Meta, StoryObj } from '@storybook/nextjs';
import { warehouseMapMock } from '@robots/shared';

import { WarehouseMapPreview } from './warehouse-map-preview';

const meta = {
  title: 'Widgets/WarehouseMap/WarehouseMapPreview',
  component: WarehouseMapPreview,
  args: { map: warehouseMapMock, className: 'h-[240px] w-[360px] rounded-lg border' },
  argTypes: { map: { control: false } },
} satisfies Meta<typeof WarehouseMapPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Wide: Story = { args: { className: 'h-[200px] w-[640px] rounded-lg border' } };

export const EmptyMap: Story = {
  args: { map: { ...warehouseMapMock, obstacles: [], robots: [], stations: [] } },
};
