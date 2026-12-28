import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { validWarehouseMap, type WarehouseMapBody } from '@robots/shared';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import ru from '@locales/ru.json';
import { renderWithProviders } from '@/shared/lib/test-utils';

import { SelectionType } from '../../model/types';
import { warehouseMapStore } from '../../model/warehouse-map-store';
import { WarehouseMapProvider } from '../warehouse-map-provider';
import { ObjectInfoPanel } from './object-info-panel';

const m = ru.mapEditor;
const station = validWarehouseMap.stations[0];
const robot = validWarehouseMap.robots[0];
const other = validWarehouseMap.stations[1];
if (!station || !robot || !other)
  throw new Error('Фикстура карты должна содержать станции и робота');

interface SelectorProps {
  onReady: (select: (type: SelectionType, id: string) => void) => void;
}

const SelectorBridge = (props: SelectorProps) => {
  const { onReady } = props;
  const select = warehouseMapStore.useStore((s) => s.select);
  useEffect(() => {
    onReady(select);
  }, [onReady, select]);
  return null;
};

const renderPanel = (map: WarehouseMapBody = validWarehouseMap) => {
  const onRename = vi.fn();
  const onDelete = vi.fn();
  const onClearSelection = vi.fn();
  let select: (type: SelectionType, id: string) => void = () => {};
  renderWithProviders(
    <WarehouseMapProvider map={map}>
      <SelectorBridge
        onReady={(fn) => {
          select = fn;
        }}
      />
      <ObjectInfoPanel
        map={map}
        onRename={onRename}
        onDelete={onDelete}
        onClearSelection={onClearSelection}
      />
    </WarehouseMapProvider>,
  );
  return {
    onRename,
    onDelete,
    onClearSelection,
    select: (type: SelectionType, id: string) => act(() => select(type, id)),
  };
};

describe('ObjectInfoPanel', () => {
  it('показывает пустое состояние с подсказкой без выделения', () => {
    renderPanel();

    expect(screen.getByText(m.hints.select)).toBeInTheDocument();
  });

  it('показывает название и координаты выбранной станции', () => {
    const { select } = renderPanel();

    select(SelectionType.STATION, station.id);

    expect(screen.getByDisplayValue(station.name)).toBeInTheDocument();
    expect(screen.getByText(m.object.coordX).nextElementSibling).toHaveTextContent(
      String(station.x),
    );
    expect(screen.getByText(m.object.coordY).nextElementSibling).toHaveTextContent(
      String(station.y),
    );
  });

  it('показывает название выбранного робота', () => {
    const { select } = renderPanel();

    select(SelectionType.ROBOT, robot.id);

    expect(screen.getByDisplayValue(robot.name)).toBeInTheDocument();
  });

  it('для препятствия не выводит поле названия', () => {
    const { select } = renderPanel();

    select(SelectionType.OBSTACLE, '3,3');

    expect(screen.queryByDisplayValue(station.name)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText(m.object.coordX).nextElementSibling).toHaveTextContent('3');
  });

  it('переименовывает станцию по Enter и обрезает пробелы', async () => {
    const { select, onRename } = renderPanel();

    select(SelectionType.STATION, station.id);
    const input = screen.getByDisplayValue(station.name);
    fireEvent.change(input, { target: { value: '  Новая станция  ' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    await waitFor(() =>
      expect(onRename).toHaveBeenCalledWith(
        { type: SelectionType.STATION, id: station.id },
        'Новая станция',
      ),
    );
  });

  it('переименовывает робота при уходе из поля', async () => {
    const { select, onRename } = renderPanel();

    select(SelectionType.ROBOT, robot.id);
    const input = screen.getByDisplayValue(robot.name);
    fireEvent.change(input, { target: { value: 'R9' } });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(onRename).toHaveBeenCalledWith({ type: SelectionType.ROBOT, id: robot.id }, 'R9'),
    );
  });

  it('не сохраняет пустое название и показывает ошибку', async () => {
    const { select, onRename } = renderPanel();

    select(SelectionType.STATION, station.id);
    const input = screen.getByDisplayValue(station.name);
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);

    await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'));
    expect(onRename).not.toHaveBeenCalled();
  });

  it('не сохраняет дубль имени среди станций и показывает ошибку', async () => {
    const { select, onRename } = renderPanel();

    select(SelectionType.STATION, station.id);
    const input = screen.getByDisplayValue(station.name);
    fireEvent.change(input, { target: { value: other.name } });
    fireEvent.blur(input);

    expect(await screen.findByText(m.object.nameDuplicate)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(onRename).not.toHaveBeenCalled();
  });

  it('кнопка «Удалить» передаёт выделенный объект', () => {
    const { select, onDelete } = renderPanel();

    select(SelectionType.STATION, station.id);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(m.object.delete) }));

    expect(onDelete).toHaveBeenCalledWith({ type: SelectionType.STATION, id: station.id });
  });

  it('кнопка «Снять выделение» вызывает снятие', () => {
    const { select, onClearSelection } = renderPanel();

    select(SelectionType.ROBOT, robot.id);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(m.object.deselect) }));

    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });
});
