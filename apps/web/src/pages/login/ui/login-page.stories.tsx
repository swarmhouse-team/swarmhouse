import type { Meta, StoryObj } from '@storybook/nextjs';
import { http, HttpResponse } from 'msw';
import { expect, fireEvent } from 'storybook/test';

import { LoginPage } from './login-page';

const meta = {
  title: 'Pages/Login',
  component: LoginPage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof LoginPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Сессия ещё восстанавливается — форма не показывается. */
export const CheckingSession: Story = { parameters: { session: 'initializing' } };

export const ValidationErrors: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Войти' }));
    await expect(canvas.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  },
};

export const InvalidCredentials: Story = {
  parameters: {
    msw: [
      http.post('*/api/auth/login', () =>
        HttpResponse.json(
          { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
          { status: 401 },
        ),
      ),
    ],
  },
  play: async ({ canvas, userEvent }) => {
    // userEvent.type не обновляет контролируемые поля React 19 в Storybook — вводим через change.
    fireEvent.change(canvas.getByLabelText('Email'), { target: { value: 'owner@example.com' } });
    fireEvent.change(canvas.getByLabelText('Пароль'), { target: { value: 'wrong-password' } });
    await userEvent.click(canvas.getByRole('button', { name: 'Войти' }));
    await expect(await canvas.findByText('Неверный email или пароль')).toBeVisible();
  },
};
