import { fireEvent, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { useSessionStore } from '@/entities/session';
import { renderWithProviders } from '@/shared/lib/test-utils';

import { AccountMenu } from './account-menu';

vi.mock('@/shared/i18n/routing/navigation', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
}));

afterEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState());
  vi.unstubAllGlobals();
});

it('shows a decorative avatar skeleton while checking the session', () => {
  renderWithProviders(<AccountMenu />);

  const status = screen.getByRole('status', { name: /Проверяем сессию/ });

  expect(status.querySelector('[data-slot="skeleton"]')).toHaveAttribute('aria-hidden', 'true');
});

it('falls back to the avatar and keeps the menu usable if the profile request fails', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  useSessionStore.getState().setAccessToken('access-token');

  renderWithProviders(<AccountMenu />);

  const trigger = screen.getByRole('button', { name: 'Меню аккаунта' });
  expect(trigger.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
  expect(await screen.findByText('…')).toBeInTheDocument();
  expect(trigger.querySelector('[data-slot="skeleton"]')).not.toBeInTheDocument();

  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(await screen.findByRole('menuitem', { name: 'Профиль пользователя' })).toBeVisible();
});

it('shows the profile link and returns to the sign-in link after logout', async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/auth/me') {
      return Response.json({
        id: 'user-1',
        name: 'Анна Иванова',
        email: 'anna@example.com',
        createdAt: null,
      });
    }
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal('fetch', fetchMock);
  useSessionStore.getState().setAccessToken('access-token');

  renderWithProviders(<AccountMenu />);

  const trigger = screen.getByRole('button', { name: 'Меню аккаунта' });
  expect(trigger.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
  expect(await screen.findByText('АИ')).toBeInTheDocument();
  expect(trigger.querySelector('[data-slot="skeleton"]')).not.toBeInTheDocument();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(await screen.findByRole('menuitem', { name: 'Мои склады' })).toHaveAttribute(
    'href',
    '/warehouses?filter=mine',
  );
  expect(screen.getByRole('menuitem', { name: 'Профиль пользователя' })).toHaveAttribute(
    'href',
    '/profile',
  );
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Выйти' }));

  expect(await screen.findByRole('link', { name: 'Войти' })).toHaveAttribute('href', '/login');
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/logout',
    expect.objectContaining({ method: 'POST', credentials: 'include' }),
  );
  expect(useSessionStore.getState().accessToken).toBeNull();
});
