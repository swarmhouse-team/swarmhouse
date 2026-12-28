import { fireEvent, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import ru from '@locales/ru.json';
import { renderWithProviders } from '@/shared/lib/test-utils';
import type { WarehouseMapProps } from '@/widgets/warehouse-map';

import { MapEditor } from './map-editor';

const m = ru.mapEditor;

// Заменяем только графический холст, оставляя настоящую панель и стор редактора.
vi.mock('@/widgets/warehouse-map', async (importOriginal) => {
  const widget = await importOriginal<typeof import('@/widgets/warehouse-map')>();
  return {
    ...widget,
    WarehouseMap: ({ map }: WarehouseMapProps) => <output>{map.robots.at(-1)?.name}</output>,
  };
});

vi.mock('@/shared/i18n/routing/navigation', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn() }),
}));

describe('MapEditor', () => {
  it('обновляет холст, сводку и статус из одного черновика', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);
    const card = within(screen.getByRole('tabpanel')).getByRole('button', { name: m.tools.robot });
    fireEvent.click(card, { detail: 0 });
    expect(screen.getByRole('status')).toHaveTextContent('R4');
    expect(card).toHaveAccessibleDescription(/R5/);
    expect(screen.getByText('4 робота')).toBeInTheDocument();
    expect(screen.getByText(m.saveState.unsaved)).toBeInTheDocument();
  });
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

  it('монтирует карту склада и сводку по мок-карте', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByRole('toolbar')).toBeInTheDocument();
    expect(screen.getByText('20 × 20')).toBeInTheDocument();
  });

  it('сводка считает станции, роботов и препятствия из мок-карты', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByText('3 станции')).toBeInTheDocument();
    expect(screen.getByText('3 робота')).toBeInTheDocument();
    expect(screen.getByText('48 препятствий')).toBeInTheDocument();
  });

  it('рендерит панель с вкладками редактора', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByRole('complementary', { name: m.panel.label })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: m.panel.tabs.add })).toBeInTheDocument();
  });
});
