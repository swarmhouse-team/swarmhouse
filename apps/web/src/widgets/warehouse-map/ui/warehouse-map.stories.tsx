import type { Meta, StoryObj } from '@storybook/nextjs';
import { warehouseMapMock } from '@robots/shared';

import { WarehouseMap } from './warehouse-map';
import {
  WarehouseMapSummary,
  WarehouseMapToolbar,
  WarehouseMapZoom,
} from './warehouse-map-controls';
import { WarehouseMapProvider } from './warehouse-map-provider';

/** Холст редактора с тулбаром, зумом и сводкой — как на странице редактора склада. */
const meta = {
  title: 'Widgets/WarehouseMap/WarehouseMap',
  component: WarehouseMap,
  args: { map: warehouseMapMock },
  argTypes: { map: { control: false } },
  parameters: { layout: 'fullscreen' },
  render: ({ map }) => (
    <WarehouseMapProvider map={map}>
      <div className="relative h-[640px] w-full">
        <WarehouseMap map={map} />
        <WarehouseMapToolbar />
        <WarehouseMapZoom />
        <WarehouseMapSummary map={map} />
      </div>
    </WarehouseMapProvider>
  ),
} satisfies Meta<typeof WarehouseMap>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Editor: Story = {};

export const EmptyMap: Story = {
  args: { map: { ...warehouseMapMock, obstacles: [], robots: [], stations: [] } },
};

export const SmallMap: Story = {
  args: {
    map: { ...warehouseMapMock, width: 6, height: 4, obstacles: [], robots: [], stations: [] },
  },
};
