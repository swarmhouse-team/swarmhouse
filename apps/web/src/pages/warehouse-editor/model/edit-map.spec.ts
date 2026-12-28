import { validWarehouseMap } from '@robots/shared';
import { describe, expect, it } from 'vitest';

import { obstacleSelectionId, SelectionType } from '@/widgets/warehouse-map';

import { isMapChanged, removeObject, renameObject } from './edit-map';

const station = validWarehouseMap.stations[0];
const robot = validWarehouseMap.robots[0];
const obstacle = validWarehouseMap.obstacles[0];
if (!station || !robot || !obstacle) {
  throw new Error('Фикстура карты должна содержать станцию, робота и препятствие');
}

describe('removeObject', () => {
  it('удаляет препятствие по координатам выделения', () => {
    const selection = {
      type: SelectionType.OBSTACLE,
      id: obstacleSelectionId(obstacle.x, obstacle.y),
    };

    const result = removeObject(validWarehouseMap, selection);

    expect(result.obstacles).toHaveLength(validWarehouseMap.obstacles.length - 1);
    expect(result.obstacles).not.toContainEqual(obstacle);
  });

  it('удаляет станцию по id и не трогает роботов', () => {
    const result = removeObject(validWarehouseMap, { type: SelectionType.STATION, id: station.id });

    expect(result.stations.map((s) => s.id)).not.toContain(station.id);
    expect(result.robots).toEqual(validWarehouseMap.robots);
  });

  it('удаляет робота по id и не трогает станции', () => {
    const result = removeObject(validWarehouseMap, { type: SelectionType.ROBOT, id: robot.id });

    expect(result.robots.map((r) => r.id)).not.toContain(robot.id);
    expect(result.stations).toEqual(validWarehouseMap.stations);
  });
});

describe('renameObject', () => {
  it('меняет название станции и не трогает другие объекты', () => {
    const result = renameObject(
      validWarehouseMap,
      { type: SelectionType.STATION, id: station.id },
      'Новая',
    );

    expect(result.stations.find((s) => s.id === station.id)?.name).toBe('Новая');
    expect(result.robots).toEqual(validWarehouseMap.robots);
  });

  it('меняет название робота', () => {
    const result = renameObject(
      validWarehouseMap,
      { type: SelectionType.ROBOT, id: robot.id },
      'R9',
    );

    expect(result.robots.find((r) => r.id === robot.id)?.name).toBe('R9');
    expect(result.stations).toEqual(validWarehouseMap.stations);
  });
});

describe('isMapChanged', () => {
  it('одинаковые карты не считаются изменёнными', () => {
    expect(isMapChanged(validWarehouseMap, validWarehouseMap)).toBe(false);
  });

  it('удаление объекта считается изменением', () => {
    const changed = removeObject(validWarehouseMap, {
      type: SelectionType.ROBOT,
      id: robot.id,
    });

    expect(isMapChanged(validWarehouseMap, changed)).toBe(true);
  });

  it('переименование считается изменением', () => {
    const changed = renameObject(
      validWarehouseMap,
      { type: SelectionType.STATION, id: station.id },
      'Новая',
    );

    expect(isMapChanged(validWarehouseMap, changed)).toBe(true);
  });
});
