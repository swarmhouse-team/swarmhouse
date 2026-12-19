import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect } from 'storybook/test';

import { SessionLoading } from './session-loading';

const meta = {
  title: 'Entities/Session/SessionLoading',
  component: SessionLoading,
} satisfies Meta<typeof SessionLoading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toBeVisible();
  },
};

export const FullScreen: Story = {
  args: { className: 'min-h-96' },
  parameters: { layout: 'fullscreen' },
};
