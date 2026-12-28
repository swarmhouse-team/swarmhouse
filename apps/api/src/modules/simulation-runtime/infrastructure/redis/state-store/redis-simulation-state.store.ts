import type Redis from 'ioredis';

import {
  SimulationStateStore,
  type SimulationRunIdentity,
  type SimulationStateWriteResult,
} from '../../../application/ports';

import { SimulationStateCorruptError } from '../../../application/errors';

import { simulationRunSchema, type SimulationRun } from '../../../domain/simulation-run';

import {
  COMPARE_AND_SET_SCRIPT,
  RELEASE_LOCK_SCRIPT,
  RESET_CORRUPT_STATE_SCRIPT,
} from './simulation-state.scripts';

export class RedisSimulationStateStore extends SimulationStateStore {
  constructor(
    private readonly getRedis: () => Promise<Redis>,
    private readonly keyPrefix: string,
    private readonly lockTtlMs: number,
    private readonly heartbeatTtlMs: number,
  ) {
    super();
  }

  private warehouseKey(warehouseId: string): string {
    const prefix = this.keyPrefix.endsWith(':') ? this.keyPrefix : `${this.keyPrefix}:`;

    return `${prefix}warehouse:${warehouseId}`;
  }

  private runKey(warehouseId: string): string {
    return `${this.warehouseKey(warehouseId)}:run`;
  }

  private lockKey(warehouseId: string): string {
    return `${this.warehouseKey(warehouseId)}:lock`;
  }

  private heartbeatKey(warehouseId: string): string {
    return `${this.warehouseKey(warehouseId)}:heartbeat`;
  }

  async get(warehouseId: string): Promise<SimulationRun | null> {
    const redis = await this.getRedis();
    const raw = await redis.get(this.runKey(warehouseId));

    if (raw === null) {
      return null;
    }

    return this.parseRun(warehouseId, raw);
  }

  async hasActiveHeartbeat(
    warehouseId: string,
    execution: Extract<SimulationRunIdentity, { status: 'running' }>,
  ): Promise<boolean> {
    const redis = await this.getRedis();

    const raw = await redis.get(this.heartbeatKey(warehouseId));

    if (raw === null) {
      return false;
    }

    let data: unknown;

    try {
      data = JSON.parse(raw);
    } catch {
      return false;
    }

    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return false;
    }

    const heartbeat = data as Record<string, unknown>;

    return (
      heartbeat.id === execution.id &&
      heartbeat.status === 'running' &&
      heartbeat.executionId === execution.executionId &&
      heartbeat.ownerInstanceId === execution.ownerInstanceId
    );
  }

  async tryAcquire(warehouseId: string, token: string): Promise<boolean> {
    const redis = await this.getRedis();

    const result = await redis.set(this.lockKey(warehouseId), token, 'PX', this.lockTtlMs, 'NX');

    return result === 'OK';
  }

  async release(warehouseId: string, token: string): Promise<boolean> {
    const redis = await this.getRedis();

    const result: unknown = await redis.eval(
      RELEASE_LOCK_SCRIPT,
      1,
      this.lockKey(warehouseId),
      token,
    );

    if (result !== 0 && result !== 1) {
      throw new Error('Unexpected lock release result');
    }

    return result === 1;
  }

  async compareAndSet(
    warehouseId: string,
    lockToken: string,
    expected: SimulationRunIdentity | null,
    next: SimulationRun | null,
  ): Promise<SimulationStateWriteResult> {
    if (next !== null && next.warehouseId !== warehouseId) {
      throw new Error(`Simulation warehouse ID mismatch: ${warehouseId}`);
    }

    const redis = await this.getRedis();

    const expectedRaw = this.serializeIdentity(expected);

    const nextRaw = next === null ? '' : JSON.stringify(next);

    const result: unknown = await redis.eval(
      COMPARE_AND_SET_SCRIPT,
      3,
      this.lockKey(warehouseId),
      this.runKey(warehouseId),
      this.heartbeatKey(warehouseId),
      lockToken,
      expectedRaw,
      nextRaw,
      this.heartbeatTtlMs,
    );

    if (result === 'applied' || result === 'conflict' || result === 'lock-lost') {
      return result;
    }

    throw new Error('Unexpected simulation state write result');
  }

  async resetCorruptState(
    warehouseId: string,
    lockToken: string,
  ): Promise<SimulationStateWriteResult> {
    const redis = await this.getRedis();
    const raw = await redis.get(this.runKey(warehouseId));

    if (raw === null) {
      return 'conflict';
    }

    try {
      this.parseRun(warehouseId, raw);
      return 'conflict';
    } catch (error) {
      if (!(error instanceof SimulationStateCorruptError)) {
        throw error;
      }
    }

    const result: unknown = await redis.eval(
      RESET_CORRUPT_STATE_SCRIPT,
      3,
      this.lockKey(warehouseId),
      this.runKey(warehouseId),
      this.heartbeatKey(warehouseId),
      lockToken,
      raw,
    );

    if (result === 'applied' || result === 'conflict' || result === 'lock-lost') {
      return result;
    }

    throw new Error('Unexpected simulation state reset result');
  }

  private parseRun(warehouseId: string, raw: string): SimulationRun {
    let data: unknown;

    try {
      data = JSON.parse(raw);
    } catch {
      throw new SimulationStateCorruptError(
        `Invalid simulation run JSON for warehouse ${warehouseId}`,
      );
    }

    const result = simulationRunSchema.safeParse(data);

    if (!result.success) {
      throw new SimulationStateCorruptError(`Invalid simulation run for warehouse ${warehouseId}`);
    }

    if (result.data.warehouseId !== warehouseId) {
      throw new SimulationStateCorruptError(`Simulation warehouse ID mismatch: ${warehouseId}`);
    }

    return result.data;
  }

  private serializeIdentity(identity: SimulationRunIdentity | null): string {
    if (identity === null) {
      return '';
    }

    if (identity.status === 'running') {
      return JSON.stringify({
        id: identity.id,
        status: identity.status,
        executionId: identity.executionId,
        ownerInstanceId: identity.ownerInstanceId,
      });
    }

    return JSON.stringify({
      id: identity.id,
      status: identity.status,
    });
  }
}
