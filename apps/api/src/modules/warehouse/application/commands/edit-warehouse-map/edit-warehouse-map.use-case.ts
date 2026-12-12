import type { StationReferences } from '../../station-references';
import { MapObjectNotFoundError } from '../../../domain/errors/map.errors';
import { type WarehouseAccess } from '../../warehouse-access';
import type { EditWarehouseMapOperation } from '@robots/shared';

import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { LoggerPort } from '../../../../../common/application/logger.port';
import { Position } from '../../../../../common/domain/position';
import type { WarehouseMap } from '../../../domain/entities/warehouse-map';
import { normalizeId } from '../../../domain/vo/id';
import {
  MapVersionConflictError,
  WarehouseMapNotFoundError,
} from '../../errors/application.errors';
import { restoreStoredWarehouseMap } from '../../mapping/restore-stored-warehouse-map';
import type { Transaction } from '../../../../../common/application/transaction';
import type { WarehouseMapRepository } from '../../ports/repositories/warehouse-map.repository';
import type { WarehouseNotifier } from '../../ports/system/warehouse-notifier';
import type { EditWarehouseMapInput, EditWarehouseMapResult } from './edit-warehouse-map.types';

interface AppliedEdit {
  changed: boolean;
  createdId?: string;
}

/**
 * Applies one map edit inside a transaction.
 * A no-op returns the consistent snapshot and version of the state it read.
 * `expectedVersion` is checked against that read. A later concurrent change is allowed.
 * A changing `save` performs its own atomic version check.
 */
export class EditWarehouseMap {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly transaction: Transaction,
    private readonly maps: WarehouseMapRepository,
    private readonly ids: IdGenerator,
    private readonly logger: LoggerPort,
    private readonly notifier: WarehouseNotifier,
    private readonly references: Pick<StationReferences, 'release'>,
  ) {}

  async execute(input: EditWarehouseMapInput): Promise<EditWarehouseMapResult> {
    return this.transaction.run(async () => {
      const missing = new WarehouseMapNotFoundError({ mapId: input.mapId });
      const warehouseId = await this.maps.warehouseIdForMap(input.mapId);
      if (!warehouseId) throw missing;
      await this.access.requireOwner(warehouseId, input.actorUserId, missing);
      const record =
        input.operation.type === 'removeStation'
          ? await this.maps.findMapForStationRemoval(input.mapId)
          : await this.maps.findById(input.mapId);
      if (!record) {
        throw new WarehouseMapNotFoundError({ mapId: input.mapId });
      }
      if (record.version !== input.expectedVersion) {
        throw new MapVersionConflictError({
          mapId: input.mapId,
          expectedVersion: input.expectedVersion,
          actualVersion: record.version,
        });
      }

      const map = restoreStoredWarehouseMap(record.snapshot);
      if (input.operation.type === 'removeStation') {
        const stationId = normalizeId(input.operation.stationId);
        if (!map.getStations().some((s) => s.id === stationId))
          throw new MapObjectNotFoundError('station');
        await this.references.release(warehouseId, record.version, input.operation);
      }
      const applied = this.apply(map, input.operation);
      if (!applied.changed) {
        this.transaction.afterCommit('warehouse.log_failed', () =>
          this.logger.debug('warehouse.map.noop', {
            mapId: input.mapId,
            operationType: input.operation.type,
            version: record.version,
          }),
        );
        return {
          mapId: input.mapId,
          version: record.version,
          changed: false,
          snapshot: map.snapshot(),
        };
      }

      const saved = await this.maps.save(map, input.expectedVersion);
      if (saved.status === 'conflict') {
        throw new MapVersionConflictError({
          mapId: input.mapId,
          expectedVersion: input.expectedVersion,
          actualVersion: saved.actualVersion,
        });
      }
      if (saved.status === 'not_found') {
        throw new WarehouseMapNotFoundError({ mapId: input.mapId });
      }

      const change = {
        mapId: input.mapId,
        version: saved.version,
        ...(applied.createdId === undefined ? {} : { createdId: applied.createdId }),
      };
      const notice = {
        ...change,
        warehouseId: map.warehouseId,
        operation: publishedOperation(structuredClone(input.operation)),
      };
      this.transaction.afterCommit('warehouse.realtime.publish_failed', () =>
        this.notifier.mapChanged(notice),
      );
      this.transaction.afterCommit('warehouse.log_failed', () =>
        this.logger.info('warehouse.map.updated', {
          ...change,
          operationType: notice.operation.type,
        }),
      );
      return { ...change, changed: true, snapshot: map.snapshot() };
    });
  }

  private apply(map: WarehouseMap, operation: EditWarehouseMapOperation): AppliedEdit {
    switch (operation.type) {
      case 'addObstacle':
        map.addObstacle(Position.create(operation.position.x, operation.position.y));
        return { changed: true };
      case 'moveObstacle':
        return { changed: this.moveObstacle(map, operation.from, operation.to) };
      case 'removeObstacle':
        map.removeObstacle(Position.create(operation.position.x, operation.position.y));
        return { changed: true };
      case 'placeRobot':
        return this.placeRobot(map, operation.name, operation.position);
      case 'moveRobot':
        return {
          changed: this.moveRobot(map, operation.robotId, operation.position),
        };
      case 'removeRobot':
        map.removeRobot(operation.robotId);
        return { changed: true };
      case 'placeStation':
        return this.placeStation(map, operation);
      case 'moveStation':
        return {
          changed: this.moveStation(map, operation.stationId, operation.position),
        };
      case 'removeStation':
        map.removeStation(operation.stationId);
        return { changed: true };
      default:
        return assertNever(operation);
    }
  }

  private placeRobot(
    map: WarehouseMap,
    name: string,
    point: { x: number; y: number },
  ): AppliedEdit {
    const position = Position.create(point.x, point.y);
    const id = this.ids.next();
    map.placeRobot(id, name, position);
    return { changed: true, createdId: id };
  }

  private placeStation(
    map: WarehouseMap,
    operation: Extract<EditWarehouseMapOperation, { type: 'placeStation' }>,
  ): AppliedEdit {
    const position = Position.create(operation.position.x, operation.position.y);
    const id = this.ids.next();
    map.placeStation(id, operation.name, position);
    return { changed: true, createdId: id };
  }

  private moveStation(
    map: WarehouseMap,
    stationId: string,
    point: { x: number; y: number },
  ): boolean {
    const id = normalizeId(stationId);
    const position = Position.create(point.x, point.y);
    const station = map.getStations().find((item) => item.id === id);
    if (station && station.position.equals(position)) {
      return false;
    }

    map.moveStation(id, position);
    return true;
  }

  private moveRobot(map: WarehouseMap, robotId: string, point: { x: number; y: number }): boolean {
    const id = normalizeId(robotId);
    const position = Position.create(point.x, point.y);
    const robot = map.getRobots().find((item) => item.id === id);
    if (robot && robot.position.equals(position)) {
      return false;
    }

    map.moveRobot(id, position);
    return true;
  }

  private moveObstacle(
    map: WarehouseMap,
    fromPoint: { x: number; y: number },
    toPoint: { x: number; y: number },
  ): boolean {
    const from = Position.create(fromPoint.x, fromPoint.y);
    const to = Position.create(toPoint.x, toPoint.y);
    const exists = map.getObstacles().some((obstacle) => obstacle.equals(from));
    if (exists && from.equals(to)) {
      return false;
    }

    map.moveObstacle(from, to);
    return true;
  }
}

function assertNever(value: never): never {
  throw new Error(`Unexpected operation: ${JSON.stringify(value)}`);
}

function publishedOperation(operation: EditWarehouseMapOperation): EditWarehouseMapOperation {
  switch (operation.type) {
    case 'moveRobot':
    case 'removeRobot':
      return { ...operation, robotId: normalizeId(operation.robotId) };
    case 'removeStation':
      return { type: 'removeStation', stationId: normalizeId(operation.stationId) };
    case 'moveStation':
      return { ...operation, stationId: normalizeId(operation.stationId) };
    default:
      return { ...operation };
  }
}
