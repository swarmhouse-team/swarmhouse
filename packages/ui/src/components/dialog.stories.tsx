import type { Meta, StoryObj } from '@storybook/react';
import { type ComponentProps, useState } from 'react';
import { expect, screen, waitFor } from 'storybook/test';

import { Button } from './button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog';
import { Input } from './input';
import { Label } from './label';

const meta = {
  title: 'Dialog',
  component: Dialog,
  subcomponents: {
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogBody,
    DialogFooter,
  },
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

function DialogExample() {
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Переименовать склад</DialogTitle>
        <DialogDescription>Новое название увидят все участники склада.</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-2">
        <Label htmlFor="dialog-name">Название</Label>
        <Input id="dialog-name" defaultValue="Центральный склад" />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline">Отмена</Button>
        <Button>Сохранить</Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** В UI kit нет DialogTrigger: диалог управляется через `open` / `onOpenChange`. */
function ControlledDialog(props: ComponentProps<typeof Dialog>) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>Переименовать</Button>
      <Dialog {...props} open={open} onOpenChange={setOpen}>
        <DialogExample />
      </Dialog>
    </>
  );
}

export const Default: Story = {
  render: (args) => <ControlledDialog {...args} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Переименовать' }));
    // Диалог появляется с анимацией: ждём, пока она закончится.
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  },
};

export const Open: Story = {
  args: { open: true },
  render: (args) => (
    <Dialog {...args}>
      <DialogExample />
    </Dialog>
  ),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Переименовать склад' });
    await waitFor(() => expect(dialog).toBeVisible());
  },
};

export const LongContent: Story = {
  args: { open: true },
  render: (args) => (
    <Dialog {...args}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Журнал событий</DialogTitle>
          <DialogDescription>
            Тело прокручивается, шапка и футер остаются на месте.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {Array.from({ length: 40 }, (_, index) => (
            <p key={index} className="text-sm">
              Событие №{index + 1}: робот R{(index % 3) + 1} доставил груз.
            </p>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button>Готово</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};

export const CloseButton: Story = {
  args: { defaultOpen: true },
  render: (args) => (
    <Dialog {...args}>
      <DialogExample />
    </Dialog>
  ),
  play: async ({ userEvent }) => {
    // Подпись кнопки закрытия приходит из UiTextProvider (в приложении — из словаря next-intl).
    await userEvent.click(await screen.findByRole('button', { name: 'Закрыть' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  },
};
