import { createTaskRequestSchema } from '@robots/shared';
import { ZodValidationException } from 'nestjs-zod';
import { expect, it } from 'vitest';
import { mapThrownError } from './map-thrown-error';

it('maps identical stations for direct and wrapped validation errors', () => {
  const result = createTaskRequestSchema.safeParse({
    fromStationId: 'a',
    toStationId: 'a',
    idempotencyKey: 'key',
  });
  if (result.success) throw new Error('Expected invalid route');
  for (const error of [result.error, new ZodValidationException(result.error)]) {
    expect(mapThrownError(error)).toMatchObject({
      status: 400,
      body: { code: 'TASK_SAME_STATIONS', details: [{ path: 'toStationId' }] },
    });
  }
});
