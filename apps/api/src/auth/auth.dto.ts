import {
  apiErrorSchema,
  loginRequestSchema,
  loginResponseSchema,
  meResponseSchema,
  registerRequestSchema,
  registerResponseSchema,
} from '@robots/shared';
import { createZodDto } from 'nestjs-zod';

export class RegisterRequestDto extends createZodDto(registerRequestSchema) {}

export class RegisterResponseDto extends createZodDto(registerResponseSchema) {}

export class AuthErrorDto extends createZodDto(apiErrorSchema) {}

export class LoginRequestDto extends createZodDto(loginRequestSchema) {}

export class LoginResponseDto extends createZodDto(loginResponseSchema) {}

export class MeResponseDto extends createZodDto(meResponseSchema) {}
