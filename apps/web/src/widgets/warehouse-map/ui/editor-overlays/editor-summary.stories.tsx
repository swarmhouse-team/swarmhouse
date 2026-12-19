import type { Meta, StoryObj } from '@storybook/nextjs';

import { EditorSummary } from './editor-overlays';

/** Сводка по карте: размер и количество объектов, склонения — из словаря. */
const meta = {
  title: 'Widgets/WarehouseMap/EditorSummary',
  component: EditorSummary,
  args: { summary: { width: 20, height: 12, stations: 3, robots: 3, obstacles: 48 } },
  decorators: [
    (Story) => (
      <div className="relative h-24 w-full max-w-xl rounded-lg border bg-muted">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EditorSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Singular: Story = {
  args: { summary: { width: 5, height: 5, stations: 1, robots: 1, obstacles: 1 } },
};

export const Empty: Story = {
  args: { summary: { width: 10, height: 10, stations: 0, robots: 0, obstacles: 0 } },
};
