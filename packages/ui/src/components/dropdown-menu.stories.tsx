import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen } from 'storybook/test';

import { Button } from './button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu';
import { Icon } from './icon';

const meta = {
  title: 'DropdownMenu',
  component: DropdownMenu,
  subcomponents: { DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem },
  args: { onOpenChange: fn() },
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Действия со складом">
          <Icon name="ellipsis" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem>Настройки</DropdownMenuItem>
        <DropdownMenuItem disabled>Экспорт (скоро)</DropdownMenuItem>
        <DropdownMenuItem variant="destructive">Удалить</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Действия со складом' }));
    await expect(await screen.findByRole('menuitem', { name: 'Удалить' })).toBeVisible();
    await expect(screen.getByRole('menuitem', { name: 'Экспорт (скоро)' })).toHaveAttribute(
      'data-disabled',
    );
  },
};

export const Open: Story = {
  args: { defaultOpen: true, modal: false },
};
