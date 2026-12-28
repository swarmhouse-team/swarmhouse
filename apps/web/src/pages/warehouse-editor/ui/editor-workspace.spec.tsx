import { act, fireEvent, screen } from '@testing-library/react';
import { validWarehouseMap, type WarehouseMapBody } from '@robots/shared';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import ru from '@locales/ru.json';
import { renderWithProviders } from '@/shared/lib/test-utils';
import {
  SelectionType,
  useWarehouseMapSelection,
  WarehouseMapProvider,
} from '@/widgets/warehouse-map';

import { EditorWorkspace } from './editor-workspace';

const m = ru.mapEditor;
const station = validWarehouseMap.stations[0];
const robot = validWarehouseMap.robots[0];
if (!station || !robot) throw new Error('Фикстура карты должна содержать станцию и робота');

interface SelectionBridgeProps {
  onReady: (select: (type: SelectionType, id: string) => void) => void;
}

const SelectionBridge = (props: SelectionBridgeProps) => {
  const { onReady } = props;
  const { select } = useWarehouseMapSelection();
  useEffect(() => {
    onReady(select);
  }, [onReady, select]);
  return null;
};

const renderWorkspace = (map: WarehouseMapBody = validWarehouseMap) => {
  const onMapChange = vi.fn();
  let select: (type: SelectionType, id: string) => void = () => {};
  renderWithProviders(
    <WarehouseMapProvider map={map}>
      <SelectionBridge
        onReady={(fn) => {
          select = fn;
        }}
      />
      <EditorWorkspace map={map} onMapChange={onMapChange} />
    </WarehouseMapProvider>,
  );
  return {
    onMapChange,
    select: (type: SelectionType, id: string) => act(() => select(type, id)),
  };
};

describe('EditorWorkspace', () => {
  it('выделение открывает вкладку «Объект»', () => {
    const { select } = renderWorkspace();

    expect(screen.getByRole('tab', { name: m.panel.tabs.add })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    select(SelectionType.STATION, station.id);

    expect(screen.getByRole('tab', { name: m.panel.tabs.object })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('клавиша Delete удаляет выделенную станцию и снимает выделение', () => {
    const { select, onMapChange } = renderWorkspace();

    select(SelectionType.STATION, station.id);
    fireEvent.keyDown(document.body, { key: 'Delete' });

    const next = onMapChange.mock.calls[0]?.[0] as WarehouseMapBody;
    expect(next.stations.map((s) => s.id)).not.toContain(station.id);
    expect(screen.getByText(m.hints.select)).toBeInTheDocument();
  });

  it('клавиша Esc снимает выделение без изменения карты', () => {
    const { select, onMapChange } = renderWorkspace();

    select(SelectionType.ROBOT, robot.id);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(onMapChange).not.toHaveBeenCalled();
    expect(screen.getByText(m.hints.select)).toBeInTheDocument();
  });

  it('клавиша Delete в поле ввода не удаляет объект', () => {
    const { select, onMapChange } = renderWorkspace();

    select(SelectionType.STATION, station.id);
    fireEvent.keyDown(screen.getByDisplayValue(station.name), { key: 'Delete' });

    expect(onMapChange).not.toHaveBeenCalled();
  });
});
