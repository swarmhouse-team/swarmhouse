import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AccessPayload } from '../../auth/auth.service';

export const ActorUserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest<{ user: AccessPayload }>().user.sub,
);
