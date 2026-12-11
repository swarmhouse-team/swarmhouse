import { z } from 'zod';

const authEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  // Zod's email format accepts ASCII addresses, so each accepted character is one byte.
  .max(254)
  .email()
  .refine((email) => email.indexOf('@') <= 64, 'Email local part must be at most 64 bytes')
  .describe('Email is trimmed and lowercased before validation. Local part: at most 64 bytes.');

function passwordSchema(minLength: number) {
  const maxLength = 128;
  return z
    .string()
    .superRefine((password, ctx) => {
      const length = Array.from(password).length;
      if (length < minLength) {
        ctx.addIssue({ code: 'too_small', origin: 'string', minimum: minLength, inclusive: true });
      } else if (length > maxLength) {
        ctx.addIssue({ code: 'too_big', origin: 'string', maximum: maxLength, inclusive: true });
      }
    })
    .meta({ minLength, maxLength, format: 'password', writeOnly: true });
}

export const registerRequestSchema = z.object({
  email: authEmailSchema,
  password: passwordSchema(12),
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const registerResponseSchema = z.object({
  id: z.uuid(),
  profile: z.object({
    firstName: z.string(),
    lastName: z.string(),
    photoId: z.string().nullable(),
  }),
});

export type RegisterResponse = z.infer<typeof registerResponseSchema>;

/** Тело запроса входа. */
export const loginRequestSchema = z.object({
  email: authEmailSchema,
  password: passwordSchema(1),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** Ответ на вход: access-токен. */
export const loginResponseSchema = z.object({
  accessToken: z.string().min(1),
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;

/** Профиль текущего пользователя (`GET /auth/me`). */
export const meResponseSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  name: z.string(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
