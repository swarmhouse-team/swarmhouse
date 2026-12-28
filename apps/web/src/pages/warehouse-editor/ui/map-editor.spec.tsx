import { screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import ru from '@locales/ru.json';
import { renderWithProviders } from '@/shared/lib/test-utils';

import { warehouseMapMock } from '@robots/shared';
import { MapEditor } from './map-editor';

const m = ru.mapEditor;

vi.mock('@/shared/i18n/routing/navigation', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  http: async (url: string) => (url.endsWith('/map') ? warehouseMapMock : { items: [], total: 0 }),
}));

describe('MapEditor', () => {
  it('принимает roomId из пропсов', () => {
    const { container } = renderWithProviders(<MapEditor roomId="room-42" />);

    expect(container.querySelector('[data-room-id="room-42"]')).toBeInTheDocument();
  });

  it('рендерит шапку с названием, статусом сохранения и кнопкой «Сохранить»', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByText(m.warehouseName)).toBeInTheDocument();
    expect(screen.getByText(m.saveState.saved)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: m.save })).toBeDisabled();
  });

  it('монтирует карту склада и сводку по мок-карте', async () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(await screen.findByRole('toolbar')).toBeInTheDocument();
    expect(screen.getByText('20 × 20')).toBeInTheDocument();
  });

  it('сводка считает станции, роботов и препятствия из мок-карты', async () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(await screen.findByText('3 станции')).toBeInTheDocument();
    expect(screen.getByText('3 робота')).toBeInTheDocument();
    expect(screen.getByText('48 препятствий')).toBeInTheDocument();
  });

  it('рендерит панель с вкладками редактора', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByRole('complementary', { name: m.panel.label })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: m.panel.tabs.add })).toBeInTheDocument();
  });
});
