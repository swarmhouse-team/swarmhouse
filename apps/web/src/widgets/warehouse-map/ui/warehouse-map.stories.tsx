import type { Meta, StoryObj } from '@storybook/nextjs';
import { warehouseMapMock } from '@robots/shared';
import { expect, fireEvent, waitFor, within } from 'storybook/test';

import { WarehouseMap } from './warehouse-map';
import {
  WarehouseMapSummary,
  WarehouseMapToolbar,
  WarehouseMapZoom,
} from './warehouse-map-controls';
import { WarehouseMapProvider } from './warehouse-map-provider';
import { warehouseMapStore } from '../model/warehouse-map-store';
import { AddObjectsPanel } from './add-objects-panel';
import { CELL, centeredPosition } from '../lib/viewport';

function EditorCanvas() {
  const map = warehouseMapStore.useStore((s) => s.map);
  return (
    <div className="relative h-[640px] w-full">
      <WarehouseMap map={map} />
      <WarehouseMapToolbar />
      <WarehouseMapZoom />
      <WarehouseMapSummary map={map} />
    </div>
  );
}

/** Холст редактора с тулбаром, зумом и сводкой — как на странице редактора склада. */
const meta = {
  title: 'Widgets/WarehouseMap/WarehouseMap',
  component: WarehouseMap,
  args: { map: warehouseMapMock },
  argTypes: { map: { control: false } },
  parameters: { layout: 'fullscreen' },
  render: ({ map }) => (
    <WarehouseMapProvider map={map}>
      <EditorCanvas />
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

export const ObjectPlacement: Story = {
  name: 'Добавление и перемещение объектов',
  globals: { locale: 'ru' },
  args: {
    map: {
      ...warehouseMapMock,
      width: 5,
      height: 5,
      stations: [],
      robots: [{ ...warehouseMapMock.robots[0]!, x: 1, y: 1 }],
      obstacles: [{ x: 2, y: 1 }],
    },
  },
  render: ({ map }) => (
    <WarehouseMapProvider map={map}>
      <div className="app-editor grid grid-cols-[minmax(0,1fr)_320px] bg-background">
        <EditorCanvas />
        <aside className="border-l border-border">
          <AddObjectsPanel />
        </aside>
      </div>
    </WarehouseMapProvider>
  ),
  play: async ({ canvas, canvasElement, args, step }) => {
    const surface = await waitFor(() => {
      const element = canvasElement.querySelector<HTMLElement>('.konvajs-content');
      if (!element) throw new Error('Ожидание холста карты');
      return element;
    });
    const rect = surface.getBoundingClientRect();
    const origin = centeredPosition(args.map, rect, 1);
    const point = (x: number, y: number) => ({
      clientX: rect.left + origin.x + (x + 0.5) * CELL,
      clientY: rect.top + origin.y + (y + 0.5) * CELL,
    });
    const station = within(canvas.getByRole('complementary')).getByRole('button', {
      name: 'Станция',
    });
    async function drop(source: HTMLElement, x: number, y: number) {
      const dataTransfer = new DataTransfer();
      fireEvent.dragStart(source, { dataTransfer });
      const zone = await canvas.findByRole('region', { name: 'Размещение объекта на карте' });
      const target = { dataTransfer, ...point(x, y) };
      fireEvent.dragOver(zone, target);
      fireEvent.drop(zone, target);
      fireEvent.dragEnd(source, { dataTransfer });
    }

    await step('Добавить станцию в свободную клетку', async () => {
      await drop(station, 3, 2);
      await expect(await canvas.findByText('1 станция')).toBeVisible();
    });
    await step('Попробовать поставить станцию на стеллаж', async () => {
      await drop(station, 2, 1);
      await expect(await canvas.findByRole('alert')).toHaveTextContent(
        'Клетка занята: Препятствие',
      );
      await expect(canvas.getByText('1 станция')).toBeVisible();
    });
    await step('Переместить робота и проверить, что прежняя клетка свободна', async () => {
      fireEvent.mouseDown(surface, { button: 0, ...point(1, 1) });
      await drop(surface, 3, 3);
      await drop(station, 1, 1);
      await expect(await canvas.findByText('2 станции')).toBeVisible();
      await expect(canvas.getByText('1 робот')).toBeVisible();
    });
  },
};
