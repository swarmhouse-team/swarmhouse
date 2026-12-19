import type { Meta, StoryObj } from '@storybook/nextjs';
import { http, HttpResponse } from 'msw';
import { expect } from 'storybook/test';

import { SiteHeader } from './site-header';

const me = {
  id: 'u1',
  email: 'owner@example.com',
  name: 'Игорь Петров',
  createdAt: '2026-11-01T09:00:00.000Z',
};

const meta = {
  title: 'Widgets/SiteHeader',
  component: SiteHeader,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof SiteHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Guest: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'Войти' })).toBeVisible();
  },
};

export const Landing: Story = { args: { showLandingLinks: true } };

export const SignedIn: Story = {
  parameters: {
    session: 'authenticated',
    msw: [http.get('*/api/auth/me', () => HttpResponse.json(me))],
  },
};

/** Сессия ещё восстанавливается: вместо аватара — скелетон. */
export const CheckingSession: Story = {
  parameters: { session: 'initializing' },
};
