import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { validWarehouseMap } from '@robots/shared';

import { SelectionType } from '../../model/types';
import { MapCanvas } from './map-canvas';

vi.mock('react-konva', () => ({
  Layer: ({ children }: { children?: ReactNode }) => <div data-testid="layer">{children}</div>,
  Shape: () => null,
  Rect: ({ onClick }: { onClick?: (e: { evt: MouseEvent }) => void }) => (
    <div data-testid="rect" onClick={(e) => onClick?.({ evt: e.nativeEvent })} />
  ),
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
    render(<MapCanvas map={validWarehouseMap} selection={null} onSelect={vi.fn()} />);

    expect(screen.getAllByTestId('layer')).toHaveLength(3);
  });

  it('рисует препятствия, станции и роботов из фикстуры', () => {
    render(<MapCanvas map={validWarehouseMap} selection={null} onSelect={vi.fn()} />);

    // Фон сетки + 6 препятствий + 2 станции. Выделения нет.
    expect(screen.getAllByTestId('rect')).toHaveLength(1 + 6 + 2);
    expect(screen.getAllByTestId('circle')).toHaveLength(2);
    expect(screen.getByText(station.name)).toBeInTheDocument();
    expect(screen.getByText(robot.name)).toBeInTheDocument();
  });

  it('добавляет рамку выделения для выбранного объекта', () => {
    render(
      <MapCanvas
        map={validWarehouseMap}
        selection={{ type: SelectionType.STATION, id: station.id }}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId('rect')).toHaveLength(1 + 6 + 2 + 1);
  });

  it('передаёт тип и id робота в onSelect при клике', () => {
    const onSelect = vi.fn();
    render(<MapCanvas map={validWarehouseMap} selection={null} onSelect={onSelect} />);

    const robotLayer = screen.getAllByTestId('layer')[2];
    const robotCircle = robotLayer && within(robotLayer).getAllByTestId('circle')[0];
    if (!robotCircle) throw new Error('Слой роботов должен содержать круг робота');
    fireEvent.click(robotCircle);

    expect(onSelect).toHaveBeenCalledWith(SelectionType.ROBOT, robot.id);
  });

  it('выделяет препятствие по координатам, а не по id', () => {
    const onSelect = vi.fn();
    const obstacle = validWarehouseMap.obstacles[0];
    if (!obstacle) throw new Error('Фикстура карты должна содержать препятствие');
    render(<MapCanvas map={validWarehouseMap} selection={null} onSelect={onSelect} />);

    const obstacleRect = screen.getAllByTestId('rect')[1];
    if (!obstacleRect) throw new Error('Слой препятствий должен содержать прямоугольник');
    fireEvent.click(obstacleRect);

    expect(onSelect).toHaveBeenCalledWith(SelectionType.OBSTACLE, `${obstacle.x},${obstacle.y}`);
  });

  it('не выделяет объект правой кнопкой мыши', () => {
    const onSelect = vi.fn();
    render(<MapCanvas map={validWarehouseMap} selection={null} onSelect={onSelect} />);

    const robotLayer = screen.getAllByTestId('layer')[2];
    const robotCircle = robotLayer && within(robotLayer).getAllByTestId('circle')[0];
    if (!robotCircle) throw new Error('Слой роботов должен содержать круг робота');
    fireEvent.click(robotCircle, { button: 2 });

    expect(onSelect).not.toHaveBeenCalled();
  });
});
