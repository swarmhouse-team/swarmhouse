import type { Meta, StoryObj } from '@storybook/react';
import { useForm } from 'react-hook-form';
import { expect, fireEvent, fn, waitFor } from 'storybook/test';

import { Button } from './button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from './form';
import { Input } from './input';

type Values = { name: string; email: string };

type ExampleFormProps = {
  onSubmit: (values: Values) => void;
  defaultValues?: Partial<Values>;
  /** Сразу показать ошибки валидации. */
  validateOnMount?: boolean;
};

/**
 * Обвязка react-hook-form: связывает label, поле, описание и ошибку через id и aria-атрибуты.
 * В приложении правила берутся из zod-схем `@robots/shared` (`useZodResolver`).
 */
function ExampleForm({ onSubmit, defaultValues, validateOnMount }: ExampleFormProps) {
  const form = useForm<Values>({
    defaultValues: { name: '', email: '', ...defaultValues },
    mode: 'onTouched',
    errors: validateOnMount
      ? {
          name: { type: 'required', message: 'Введите название склада' },
          email: { type: 'pattern', message: 'Некорректный email' },
        }
      : undefined,
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="grid max-w-sm gap-4" noValidate>
        <FormField
          control={form.control}
          name="name"
          rules={{ required: 'Введите название склада' }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Название склада</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormDescription>Его увидят все участники.</FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="email"
          rules={{ pattern: { value: /^\S+@\S+$/, message: 'Некорректный email' } }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Email наблюдателя</FormLabel>
              <FormControl>
                <Input type="email" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="justify-self-start">
          Создать
        </Button>
      </form>
    </Form>
  );
}

const meta = {
  title: 'Form',
  component: ExampleForm,
  subcomponents: { FormField, FormItem, FormLabel, FormControl, FormDescription, FormMessage },
  args: { onSubmit: fn() },
} satisfies Meta<typeof ExampleForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Filled: Story = {
  args: { defaultValues: { name: 'Центральный склад', email: 'observer@example.com' } },
};

export const WithErrors: Story = { args: { validateOnMount: true } };

export const SubmitValidation: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Создать' }));
    await expect(await canvas.findByText('Введите название склада')).toBeVisible();
    await expect(canvas.getByLabelText('Название склада')).toHaveAttribute('aria-invalid', 'true');
    await expect(args.onSubmit).not.toHaveBeenCalled();

    // userEvent.type не обновляет контролируемые поля React 19 в Storybook — вводим через change.
    fireEvent.change(canvas.getByLabelText('Название склада'), {
      target: { value: 'Северный склад' },
    });
    await userEvent.click(canvas.getByRole('button', { name: 'Создать' }));
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledOnce());
  },
};
