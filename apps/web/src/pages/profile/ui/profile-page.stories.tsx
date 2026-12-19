import type { Meta, StoryObj } from '@storybook/nextjs';
import { delay, http, HttpResponse } from 'msw';
import { expect } from 'storybook/test';

import { ProfilePage } from './profile-page';

const me = {
  id: 'u1',
  email: 'owner@example.com',
  name: 'Игорь Петров',
  createdAt: '2026-11-01T09:00:00.000Z',
};

const meta = {
  title: 'Pages/Profile',
  component: ProfilePage,
  parameters: {
    layout: 'fullscreen',
    session: 'authenticated',
    msw: [http.get('*/api/auth/me', () => HttpResponse.json(me))],
  },
} satisfies Meta<typeof ProfilePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(me.email)).toBeVisible();
  },
};

export const WithoutName: Story = {
  parameters: {
    msw: [http.get('*/api/auth/me', () => HttpResponse.json({ ...me, name: '', createdAt: null }))],
  },
};

export const Loading: Story = {
  parameters: {
    msw: [
      http.get('*/api/auth/me', async () => {
        await delay('infinite');
        return HttpResponse.json(me);
      }),
    ],
  },
};

export const LoadError: Story = {
  parameters: {
    msw: [
      http.get('*/api/auth/me', () =>
        HttpResponse.json({ code: 'NOT_FOUND', message: 'Not found' }, { status: 404 }),
      ),
    ],
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Не удалось загрузить профиль.')).toBeVisible();
  },
};
