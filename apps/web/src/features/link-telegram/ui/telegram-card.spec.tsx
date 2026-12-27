import { fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/shared/lib/test-utils';
import { TelegramCard } from './telegram-card';

afterEach(() => vi.unstubAllGlobals());

it('показывает имя Telegram и обновляет статус после отвязки', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ linked: true, username: 'igor' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ linked: false }));
  vi.stubGlobal('fetch', fetchMock);
  renderWithProviders(<TelegramCard userId="1" />);
  expect(await screen.findByText('Привязан @igor')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Отвязать' }));
  expect(await screen.findByRole('button', { name: 'Привязать Telegram' })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/telegram/link',
    expect.objectContaining({ method: 'DELETE' }),
  );
});
