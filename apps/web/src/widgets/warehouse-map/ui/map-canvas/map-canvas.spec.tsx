import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { validWarehouseMap } from '@robots/shared';

import { MapCanvas } from './map-canvas';

vi.mock('react-konva', () => ({
  Layer: ({ children }: { children?: ReactNode }) => <div data-testid="layer">{children}</div>,
  Shape: () => null,
  Rect: () => <div data-testid="rect" />,
  Circle: ({ onClick }: { onClick?: (e: { evt: MouseEvent }) => void }) => (
    <div data-testid="circle" onClick={(e) => onClick?.({ evt: e.nativeEvent })} />
  ),
  Image: () => null,
  Text: ({ text }: { text: string }) => <span>{text}</span>,
}));

const station = validWarehouseMap.stations[0];
const robot = validWarehouseMap.robots[0];
if (!station || !robot) throw new Error('Фикстура карты должна содержать станцию и робота');

describe('MapCanvas', () => {
  it('рендерит три слоя: сетка, объекты и роботы', () => {
    render(<MapCanvas map={validWarehouseMap} selectedId={null} onSelect={vi.fn()} />);

    expect(screen.getAllByTestId('layer')).toHaveLength(3);
  });

  it('рисует препятствия, станции и роботов из фикстуры', () => {
    render(<MapCanvas map={validWarehouseMap} selectedId={null} onSelect={vi.fn()} />);

    // Фон сетки + 6 препятствий + 2 станции. Выделения нет.
    expect(screen.getAllByTestId('rect')).toHaveLength(1 + 6 + 2);
    expect(screen.getAllByTestId('circle')).toHaveLength(2);
    expect(screen.getByText(station.name)).toBeInTheDocument();
    expect(screen.getByText(robot.name)).toBeInTheDocument();
  });

  it('добавляет рамку выделения для выбранного объекта', () => {
    render(<MapCanvas map={validWarehouseMap} selectedId={station.id} onSelect={vi.fn()} />);

    expect(screen.getAllByTestId('rect')).toHaveLength(1 + 6 + 2 + 1);
  });

  it('передаёт id робота в onSelect при клике', () => {
    const onSelect = vi.fn();
    render(<MapCanvas map={validWarehouseMap} selectedId={null} onSelect={onSelect} />);

    const robotLayer = screen.getAllByTestId('layer')[2];
    const robotCircle = robotLayer && within(robotLayer).getAllByTestId('circle')[0];
    if (!robotCircle) throw new Error('Слой роботов должен содержать круг робота');
    fireEvent.click(robotCircle);

    expect(onSelect).toHaveBeenCalledWith(robot.id);
  });

  it('не выделяет объект правой кнопкой мыши', () => {
    const onSelect = vi.fn();
    render(<MapCanvas map={validWarehouseMap} selectedId={null} onSelect={onSelect} />);

    const robotLayer = screen.getAllByTestId('layer')[2];
    const robotCircle = robotLayer && within(robotLayer).getAllByTestId('circle')[0];
    if (!robotCircle) throw new Error('Слой роботов должен содержать круг робота');
    fireEvent.click(robotCircle, { button: 2 });

    expect(onSelect).not.toHaveBeenCalled();
  });
});
