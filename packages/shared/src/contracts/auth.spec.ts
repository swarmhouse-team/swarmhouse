import { describe, expect, it } from 'vitest';

import { loginRequestSchema, registerRequestSchema } from './auth';

const password = 'a long password';

describe('registration input', () => {
  it.each([
    ['user@gmail.com', 'user@gmail.com'],
    ['\t USER@gmail.com \n', 'user@gmail.com'],
    ['user+test@gmail.com', 'user+test@gmail.com'],
    ['user_name@gmail.com', 'user_name@gmail.com'],
    ['user123@mail.example.com', 'user123@mail.example.com'],
  ])('normalizes %s to %s', (email, normalized) => {
    expect(registerRequestSchema.parse({ email, password })).toEqual({
      email: normalized,
      password,
    });
  });

  it.each([
    'user name@gmail.com',
    'user@@gmail.com',
    'user..name@gmail.com',
    'user@',
    '@gmail.com',
    'usergmail.com',
    '   ',
  ])('rejects invalid addresses such as %s', (email) => {
    expect(registerRequestSchema.safeParse({ email, password }).success).toBe(false);
  });

  it('limits the local part to 64 bytes and the normalized address to 254 bytes', () => {
    const local = 'a'.repeat(64);
    const domain = ['b'.repeat(63), 'c'.repeat(63), 'd'.repeat(57), 'com'].join('.');
    const limit = `${local}@${domain}`;
    expect(limit).toHaveLength(254);
    expect(registerRequestSchema.safeParse({ email: ` ${limit} `, password }).success).toBe(true);
    expect(registerRequestSchema.safeParse({ email: `${limit}m`, password }).success).toBe(false);
    expect(
      registerRequestSchema.safeParse({ email: `${local}a@example.com`, password }).success,
    ).toBe(false);
  });

  it.each([
    [11, false],
    [12, true],
    [128, true],
    [129, false],
  ])('validates a password of %i characters', (length, valid) => {
    const input = { email: 'user@example.com', password: '🔑'.repeat(length) };
    expect(registerRequestSchema.safeParse(input).success).toBe(valid);
  });

  it.each([
    [registerRequestSchema, '🔑'.repeat(11), { code: 'too_small', minimum: 12 }],
    [registerRequestSchema, '🔑'.repeat(129), { code: 'too_big', maximum: 128 }],
    [loginRequestSchema, '', { code: 'too_small', minimum: 1 }],
    [loginRequestSchema, '🔑'.repeat(129), { code: 'too_big', maximum: 128 }],
  ])('passes password length issues to the localization error map (%#)', (schema, input, issue) => {
    const result = schema.safeParse(
      { email: 'user@example.com', password: input },
      {
        error: (error) =>
          error.code === 'too_small' || error.code === 'too_big'
            ? 'Translated password length message'
            : undefined,
      },
    );

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        ...issue,
        path: ['password'],
        origin: 'string',
        inclusive: true,
        message: 'Translated password length message',
      }),
    ]);
  });

  it('preserves password whitespace and allows existing shorter passwords at login', () => {
    expect(
      registerRequestSchema.parse({ email: 'user@example.com', password: '  long password  ' })
        .password,
    ).toBe('  long password  ');
    expect(loginRequestSchema.parse({ email: ' USER@example.com ', password: '123456' })).toEqual({
      email: 'user@example.com',
      password: '123456',
    });
  });
});
