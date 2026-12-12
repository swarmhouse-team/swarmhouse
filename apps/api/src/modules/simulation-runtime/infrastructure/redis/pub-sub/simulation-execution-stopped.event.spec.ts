import { describe, expect, it } from 'vitest';

import {
  parseSimulationExecutionStoppedEvent,
  type SimulationExecutionStoppedEvent,
} from './simulation-execution-stopped.event';

const VALID_EVENT = {
  type: 'SIMULATION_EXECUTION_STOPPED',
  warehouseId: 'warehouse-1',
  id: 'run-1',
  executionId: 'execution-1',
  ownerInstanceId: 'api-instance-1',
} satisfies SimulationExecutionStoppedEvent;

describe('parseSimulationExecutionStoppedEvent', () => {
  it('parses a valid execution stopped event', () => {
    const message = JSON.stringify(VALID_EVENT);

    expect(parseSimulationExecutionStoppedEvent(message)).toEqual(VALID_EVENT);
  });

  it('preserves the identity of another execution', () => {
    const event = {
      ...VALID_EVENT,
      warehouseId: 'warehouse-2',
      id: 'run-2',
      executionId: 'execution-2',
      ownerInstanceId: 'api-instance-2',
    };

    expect(parseSimulationExecutionStoppedEvent(JSON.stringify(event))).toEqual(event);
  });

  it.each([
    ['malformed JSON', '{invalid'],
    ['null', 'null'],
    ['array', '[]'],
    [
      'unknown event type',
      JSON.stringify({
        ...VALID_EVENT,
        type: 'UNKNOWN_EVENT',
      }),
    ],
    [
      'missing warehouse ID',
      JSON.stringify({
        ...VALID_EVENT,
        warehouseId: undefined,
      }),
    ],
    [
      'missing execution ID',
      JSON.stringify({
        ...VALID_EVENT,
        executionId: undefined,
      }),
    ],
    [
      'missing owner instance ID',
      JSON.stringify({
        ...VALID_EVENT,
        ownerInstanceId: undefined,
      }),
    ],
    [
      'numeric run ID',
      JSON.stringify({
        ...VALID_EVENT,
        id: 123,
      }),
    ],
    [
      'empty execution ID',
      JSON.stringify({
        ...VALID_EVENT,
        executionId: '',
      }),
    ],
    [
      'whitespace-only owner instance ID',
      JSON.stringify({
        ...VALID_EVENT,
        ownerInstanceId: '   ',
      }),
    ],
    [
      'unexpected properties',
      JSON.stringify({
        ...VALID_EVENT,
        unexpected: true,
      }),
    ],
  ])('rejects %s without throwing', (_label, message) => {
    expect(parseSimulationExecutionStoppedEvent(message)).toBeNull();
  });
});
