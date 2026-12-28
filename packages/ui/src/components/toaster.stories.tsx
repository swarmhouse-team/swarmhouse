import type { Meta, StoryObj } from '@storybook/react';
import { expect, screen, waitFor } from 'storybook/test';

import { Button } from './button';
import { toast, Toaster } from './toaster';

/**
 * Toaster подключён один раз в preview Storybook (как в корневом layout приложения),
 * поэтому истории только вызывают `toast`.
 */
const meta = {
  title: 'Toaster',
  component: Toaster,
  render: () => (
    <div className="flex flex-wrap gap-3">
      <Button variant="outline" onClick={() => toast('Склад сохранён')}>
        Обычный
      </Button>
      <Button variant="outline" onClick={() => toast.success('Задание создано')}>
        Успех
      </Button>
      <Button variant="outline" onClick={() => toast.warning('Робот R2 разряжается')}>
        Предупреждение
      </Button>
      <Button variant="outline" onClick={() => toast.error('Не удалось сохранить карту')}>
        Ошибка
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast('Склад удалён', {
            description: 'Центральный склад',
            action: { label: 'Отменить', onClick: () => undefined },
          })
        }
      >
        С действием
      </Button>
    </div>
  ),
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ErrorToast: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Ошибка' }));
    const message = await screen.findByText('Не удалось сохранить карту');
    await waitFor(() => expect(message).toBeVisible());
  },
};
