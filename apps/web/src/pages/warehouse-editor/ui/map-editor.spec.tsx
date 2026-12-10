import { fireEvent, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import ru from '@locales/ru.json';
import { renderWithProviders } from '@/shared/lib/test-utils';

import { MapEditor } from './map-editor';

const m = ru.mapEditor;

vi.mock('react-konva', () => ({
  Stage: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Layer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Line: () => null,
  Rect: () => null,
  Circle: () => null,
  Text: () => null,
}));

vi.mock('@/shared/i18n/routing/navigation', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn() }),
}));

describe('MapEditor', () => {
  it('принимает roomId из пропсов', () => {
    const { container } = renderWithProviders(<MapEditor roomId="room-42" />);

    expect(container.querySelector('[data-room-id="room-42"]')).toBeInTheDocument();
  });

  it('рендерит шапку, тулбар, панель и сводку с числами из фикстуры', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByText(m.warehouseName)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: m.save })).toBeDisabled();

    const toolbar = screen.getByRole('toolbar', { name: m.tools.groupLabel });
    expect(within(toolbar).getAllByRole('button')).toHaveLength(5);

    expect(screen.getByRole('complementary', { name: m.panel.label })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: m.panel.tabs.add })).toBeInTheDocument();

    expect(screen.getByText('20 × 20')).toBeInTheDocument();
    expect(screen.getByText('3 станции')).toBeInTheDocument();
    expect(screen.getByText('3 робота')).toBeInTheDocument();
    expect(screen.getByText('48 препятствий')).toBeInTheDocument();
    expect(screen.getByText(m.saveState.saved)).toBeInTheDocument();
  });

  it('переключает активный инструмент', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    const station = screen.getByRole('button', { name: m.tools.station });
    expect(station).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(station);

    expect(station).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: m.tools.erase })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('после динамической загрузки виджета показывает подсказку активного инструмента', async () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    // По умолчанию активен ластик (см. warehouse-map-store).
    expect(await screen.findByText(m.hints.erase)).toBeInTheDocument();
  });

  it('меняет масштаб кнопками зума', () => {
    renderWithProviders(<MapEditor roomId="room-1" />);

    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: m.zoom.zoomIn }));
    expect(screen.getByText('125%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: m.zoom.zoomOut }));
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: m.zoom.zoomOut }));
    expect(screen.getByText('80%')).toBeInTheDocument();
  });
});
