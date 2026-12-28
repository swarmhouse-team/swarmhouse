import type { Meta, StoryObj } from '@storybook/nextjs';

import { MapEditor } from './map-editor';

const meta = {
  title: 'Pages/WarehouseEditor',
  component: MapEditor,
  args: { roomId: '11111111-1111-4111-8111-111111111111' },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof MapEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Пока API карты не подключено, редактор показывает мок карты из `@robots/shared`. */
export const Default: Story = {};
