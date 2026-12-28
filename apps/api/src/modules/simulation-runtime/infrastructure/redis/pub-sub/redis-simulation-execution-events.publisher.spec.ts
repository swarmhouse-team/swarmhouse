import { describe, expect, it, vi } from 'vitest';

import type { SimulationExecution } from '../../../application/ports';

import { RedisSimulationExecutionEventsPublisher } from './redis-simulation-execution-events.publisher';

const CHANNEL = 'simulation-runtime:test:execution-events';

const EXECUTION = {
  warehouseId: 'warehouse-1',
  id: 'run-1',
  executionId: 'execution-1',
  ownerInstanceId: 'api-instance-1',
} satisfies SimulationExecution;

function setup() {
  const client = {
    publish: vi.fn<(channel: string, message: string) => Promise<number>>().mockResolvedValue(1),
  };

  const getClient = vi.fn(async () => client);

  const publisher = new RedisSimulationExecutionEventsPublisher(getClient, CHANNEL);

  return {
    client,
    getClient,
    publisher,
  };
}

describe('RedisSimulationExecutionEventsPublisher', () => {
  it('does not acquire a Redis client during construction', () => {
    const ctx = setup();

    expect(ctx.getClient).not.toHaveBeenCalled();
    expect(ctx.client.publish).not.toHaveBeenCalled();
  });

  it('publishes an execution stopped event to the configured channel', async () => {
    const ctx = setup();

    await ctx.publisher.publishStopped(EXECUTION);

    expect(ctx.client.publish).toHaveBeenCalledTimes(1);

    const call = ctx.client.publish.mock.calls[0];

    if (!call) {
      throw new Error('Expected a published event');
    }

    const [channel, message] = call;

    expect(channel).toBe(CHANNEL);

    expect(JSON.parse(message)).toEqual({
      type: 'SIMULATION_EXECUTION_STOPPED',
      warehouseId: EXECUTION.warehouseId,
      id: EXECUTION.id,
      executionId: EXECUTION.executionId,
      ownerInstanceId: EXECUTION.ownerInstanceId,
    });
  });

  it('publishes the identity of the requested execution', async () => {
    const ctx = setup();

    const execution: SimulationExecution = {
      warehouseId: 'warehouse-2',
      id: 'run-2',
      executionId: 'execution-2',
      ownerInstanceId: 'api-instance-2',
    };

    await ctx.publisher.publishStopped(execution);

    const call = ctx.client.publish.mock.calls[0];

    if (!call) {
      throw new Error('Expected a published event');
    }

    const [, message] = call;

    expect(JSON.parse(message)).toEqual({
      type: 'SIMULATION_EXECUTION_STOPPED',
      ...execution,
    });
  });

  it('succeeds when no subscribers are connected', async () => {
    const ctx = setup();

    ctx.client.publish.mockResolvedValue(0);

    await expect(ctx.publisher.publishStopped(EXECUTION)).resolves.toBeUndefined();

    expect(ctx.client.publish).toHaveBeenCalledTimes(1);
  });

  it('propagates a Redis connection failure', async () => {
    const ctx = setup();

    const error = new Error('Redis unavailable');

    ctx.getClient.mockRejectedValue(error);

    await expect(ctx.publisher.publishStopped(EXECUTION)).rejects.toBe(error);

    expect(ctx.client.publish).not.toHaveBeenCalled();
  });

  it('propagates a publication failure without retrying', async () => {
    const ctx = setup();

    const error = new Error('Redis publication failed');

    ctx.client.publish.mockRejectedValue(error);

    await expect(ctx.publisher.publishStopped(EXECUTION)).rejects.toBe(error);

    expect(ctx.client.publish).toHaveBeenCalledTimes(1);
  });
});
