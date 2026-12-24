import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

@Injectable()
export class BotSecretGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext) {
    const secret = this.config.get<string>('BOT_INTERNAL_SECRET');
    const header = context.switchToHttp().getRequest<Request>().headers['x-bot-internal-secret'];
    if (!secret || typeof header !== 'string' || !timingSafeEqual(digest(secret), digest(header))) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
