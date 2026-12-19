import { describe, expect, it } from 'vitest';

import {
  pauseSimulationResponseSchema,
  simulationStatusSchema,
  startSimulationResponseSchema,
  stopSimulationResponseSchema,
} from './simulation-runtime';

const warehouseId = '01900000-0000-7000-8000-000000000001';
const runId = '01900000-0000-7000-8000-000000000002';

describe('Simulation runtime contracts', () => {
  describe('simulationStatusSchema', () => {
    it.each(['idle', 'running', 'paused', 'error', 'interrupted'])(
      'accepts %s status',
      (status) => {
        expect(simulationStatusSchema.safeParse(status).success).toBe(true);
      },
    );

    it('rejects an unknown status', () => {
      expect(simulationStatusSchema.safeParse('stopped').success).toBe(false);
    });
  });

  describe('startSimulationResponseSchema', () => {
    const response = {
      warehouseId,
      runId,
      status: 'running',
    };

    it('accepts a valid response', () => {
      expect(startSimulationResponseSchema.parse(response)).toEqual(response);
    });

    it('rejects an invalid warehouse ID', () => {
      expect(
        startSimulationResponseSchema.safeParse({
          ...response,
          warehouseId: 'invalid',
        }).success,
      ).toBe(false);
    });

    it('rejects an invalid run ID', () => {
      expect(
        startSimulationResponseSchema.safeParse({
          ...response,
          runId: 'invalid',
        }).success,
      ).toBe(false);
    });

    it('rejects a missing run ID', () => {
      expect(
        startSimulationResponseSchema.safeParse({
          warehouseId,
          status: 'running',
        }).success,
      ).toBe(false);
    });

    it('rejects an incorrect status', () => {
      expect(
        startSimulationResponseSchema.safeParse({
          ...response,
          status: 'paused',
        }).success,
      ).toBe(false);
    });

    it('rejects internal execution fields', () => {
      expect(
        startSimulationResponseSchema.safeParse({
          ...response,
          executionId: runId,
          ownerInstanceId: runId,
        }).success,
      ).toBe(false);
    });
  });

  describe('pauseSimulationResponseSchema', () => {
    const response = {
      warehouseId,
      runId,
      status: 'paused',
    };

    it('accepts a valid response', () => {
      expect(pauseSimulationResponseSchema.parse(response)).toEqual(response);
    });

    it('rejects an invalid warehouse ID', () => {
      expect(
        pauseSimulationResponseSchema.safeParse({
          ...response,
          warehouseId: 'invalid',
        }).success,
      ).toBe(false);
    });

    it('rejects an invalid run ID', () => {
      expect(
        pauseSimulationResponseSchema.safeParse({
          ...response,
          runId: 'invalid',
        }).success,
      ).toBe(false);
    });

    it('rejects a missing run ID', () => {
      expect(
        pauseSimulationResponseSchema.safeParse({
          warehouseId,
          status: 'paused',
        }).success,
      ).toBe(false);
    });

    it('rejects an incorrect status', () => {
      expect(
        pauseSimulationResponseSchema.safeParse({
          ...response,
          status: 'running',
        }).success,
      ).toBe(false);
    });

    it('rejects internal state', () => {
      expect(
        pauseSimulationResponseSchema.safeParse({
          ...response,
          state: {},
        }).success,
      ).toBe(false);
    });
  });

  describe('stopSimulationResponseSchema', () => {
    const response = {
      warehouseId,
      status: 'idle',
    };

    it('accepts a valid response', () => {
      expect(stopSimulationResponseSchema.parse(response)).toEqual(response);
    });

    it('rejects an invalid warehouse ID', () => {
      expect(
        stopSimulationResponseSchema.safeParse({
          ...response,
          warehouseId: 'invalid',
        }).success,
      ).toBe(false);
    });

    it('rejects an incorrect status', () => {
      expect(
        stopSimulationResponseSchema.safeParse({
          ...response,
          status: 'paused',
        }).success,
      ).toBe(false);
    });

    it('rejects a run ID', () => {
      expect(
        stopSimulationResponseSchema.safeParse({
          ...response,
          runId,
        }).success,
      ).toBe(false);
    });
  });
});
