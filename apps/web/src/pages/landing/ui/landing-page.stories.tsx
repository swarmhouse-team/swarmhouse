import type { Meta, StoryObj } from '@storybook/nextjs';
import { http, HttpResponse } from 'msw';

import { LandingPage } from './landing-page';

const meta = {
  title: 'Pages/Landing',
  component: LandingPage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof LandingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Guest: Story = {};

export const SignedIn: Story = {
  parameters: {
    session: 'authenticated',
    msw: [
      http.get('*/api/auth/me', () =>
        HttpResponse.json({
          id: 'u1',
          email: 'owner@example.com',
          name: 'Игорь Петров',
          createdAt: null,
        }),
      ),
    ],
  },
};

export const English: Story = { globals: { locale: 'en' } };
