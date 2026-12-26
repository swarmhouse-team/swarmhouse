import type { Meta, StoryObj } from '@storybook/nextjs';

import { WarehouseRoleBadge } from './warehouse-role-badge';

const meta = {
  title: 'Entities/Warehouse/WarehouseRoleBadge',
  component: WarehouseRoleBadge,
  args: { role: 'owner' },
  argTypes: { role: { control: 'inline-radio', options: ['owner', 'observer'] } },
} satisfies Meta<typeof WarehouseRoleBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Owner: Story = {};

export const Observer: Story = { args: { role: 'observer' } };
