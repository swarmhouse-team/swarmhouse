import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { RequireSession } from '@/app/layout';
import { useSessionStore } from '@/entities/session';
import { renderWithProviders } from '@/shared/lib/test-utils';

import { ProfilePage } from './profile-page';

vi.mock('@/widgets/site-header', () => ({ SiteHeader: () => null }));
vi.mock('@/features/link-telegram', () => ({ TelegramCard: () => null }));

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('@/shared/i18n/routing/navigation', () => ({
  usePathname: () => '/profile',
  useRouter: () => router,
}));

const user = {
  id: 'user-1',
  name: 'Игорь Смирнов',
  email: 'igor@example.com',
  createdAt: '2026-09-12T10:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
  router.replace.mockClear();
  useSessionStore.setState(useSessionStore.getInitialState());
});

it('shows a skeleton and then displays the current user’s details', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(user)));

  renderWithProviders(<ProfilePage />);

  expect(screen.getByRole('status')).toHaveTextContent('Загружаем профиль…');
  expect(await screen.findByText(user.name)).toBeVisible();
  expect(screen.getByRole('heading', { level: 2, name: 'Личные данные' })).toBeVisible();
  expect(screen.getByText(user.email)).toBeVisible();
  expect(screen.getByText('ИС')).toBeVisible();
  expect(screen.getByText(/Аккаунт создан 12 сентября 2026/)).toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('retries a failed request and handles an unknown creation date', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ code: 'BAD_REQUEST', message: 'Error' }, { status: 400 }),
    )
    .mockResolvedValueOnce(Response.json({ ...user, createdAt: null }));
  vi.stubGlobal('fetch', fetchMock);

  renderWithProviders(<ProfilePage />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить профиль.');
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

  expect(await screen.findByText('Дата создания неизвестна')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('ends the session and redirects to login after logout from the profile', async () => {
  const fetchMock = vi.fn(async (url: string) =>
    url === '/api/auth/logout' ? new Response(null, { status: 204 }) : Response.json(user),
  );
  vi.stubGlobal('fetch', fetchMock);
  useSessionStore.getState().setAccessToken('access-token');

  renderWithProviders(
    <RequireSession>
      <ProfilePage />
    </RequireSession>,
  );

  expect(await screen.findByText(user.email)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));

  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/login',
      query: { next: '/profile' },
    }),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/auth/logout',
    expect.objectContaining({ method: 'POST', credentials: 'include' }),
  );
  expect(useSessionStore.getState().accessToken).toBeNull();
  expect(screen.queryByText(user.email)).not.toBeInTheDocument();
});
