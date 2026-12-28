import type { Decorator, Meta, StoryObj } from '@storybook/nextjs';
import { expect, fn } from 'storybook/test';

import { EditorZoom } from './editor-overlays';

/** Плавающая панель поверх холста; позиционируется absolute, поэтому в рамке. */
const mapFrame: Decorator = (Story) => (
  <div className="relative h-40 w-full max-w-xl rounded-lg border bg-muted">
    <Story />
  </div>
);

const meta = {
  title: 'Widgets/WarehouseMap/EditorZoom',
  component: EditorZoom,
  args: {
    zoom: 1,
    canZoomIn: true,
    canZoomOut: true,
    onZoomIn: fn(),
    onZoomOut: fn(),
    onCenter: fn(),
  },
  argTypes: { zoom: { control: { type: 'range', min: 0.25, max: 4, step: 0.25 } } },
  decorators: [mapFrame],
} satisfies Meta<typeof EditorZoom>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Приблизить' }));
    await expect(args.onZoomIn).toHaveBeenCalledOnce();
  },
};

export const MaxZoom: Story = { args: { zoom: 4, canZoomIn: false } };

export const MinZoom: Story = { args: { zoom: 0.25, canZoomOut: false } };
