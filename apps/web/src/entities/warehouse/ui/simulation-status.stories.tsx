import type { Meta, StoryObj } from '@storybook/nextjs';

import { SimulationStatus } from './simulation-status';

const meta = {
  title: 'Entities/Warehouse/SimulationStatus',
  component: SimulationStatus,
  argTypes: {
    status: { control: 'select', options: ['running', 'paused', 'not_started', undefined] },
  },
} satisfies Meta<typeof SimulationStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Running: Story = { args: { status: 'running' } };

export const Paused: Story = { args: { status: 'paused' } };

export const NotStarted: Story = { args: { status: 'not_started' } };

/** API ещё не отдаёт статус симуляции. */
export const Unknown: Story = {};
