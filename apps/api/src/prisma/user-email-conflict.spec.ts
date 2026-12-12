import { describe, expect, it } from 'vitest';

import { Prisma } from '../generated/prisma/client';
import { isUserEmailConflict } from './user-email-conflict';

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError('Database error', {
    code,
    clientVersion: 'test',
    meta,
  });
}

describe('isUserEmailConflict', () => {
  it.each([
    ['Prisma target fields', { target: ['email'] }],
    ['Prisma target index', { target: 'User_email_key' }],
    [
      'PostgreSQL adapter constraint index',
      {
        modelName: 'User',
        driverAdapterError: { cause: { constraint: { index: 'User_email_key' } } },
      },
    ],
    [
      'PostgreSQL adapter constraint fields',
      { driverAdapterError: { cause: { constraint: { fields: ['email'] } } } },
    ],
  ])('recognizes %s', (_description, meta) => {
    expect(isUserEmailConflict(prismaError('P2002', meta))).toBe(true);
  });

  it.each([
    ['primary key', { target: ['id'] }],
    ['composite unique key', { target: ['email', 'name'] }],
    [
      'user primary key index',
      { driverAdapterError: { cause: { constraint: { index: 'User_pkey' } } } },
    ],
    ['missing metadata', undefined],
    ['unexpected metadata', { driverAdapterError: { cause: { constraint: 'unknown' } } }],
  ])('does not classify %s as an email conflict', (_description, meta) => {
    expect(isUserEmailConflict(prismaError('P2002', meta))).toBe(false);
  });

  it('requires a Prisma unique constraint error', () => {
    expect(isUserEmailConflict(prismaError('P2003', { target: ['email'] }))).toBe(false);
    expect(isUserEmailConflict({ code: 'P2002', meta: { target: ['email'] } })).toBe(false);
  });
});
