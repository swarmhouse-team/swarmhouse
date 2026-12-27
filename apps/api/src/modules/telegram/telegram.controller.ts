import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiHeader } from '@nestjs/swagger';
import {
  telegramConfirmSchema,
  telegramLinkTokenResponseSchema,
  telegramUnlinkSchema,
} from '@robots/shared';
import { createZodDto } from 'nestjs-zod';

import { Public } from '../../common/auth/public.decorator';
import { BotSecretGuard } from './bot-secret.guard';
import { TelegramService } from './telegram.service';

class ConfirmDto extends createZodDto(telegramConfirmSchema) {}
class ChatDto extends createZodDto(telegramUnlinkSchema) {}
class LinkDto extends createZodDto(telegramLinkTokenResponseSchema) {}
type SessionRequest = { user: { sub: string } };

@ApiBearerAuth()
@Controller('telegram')
export class TelegramController {
  constructor(private readonly telegram: TelegramService) {}

  @Post('link-token')
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: LinkDto })
  link(@Req() req: SessionRequest) {
    return this.telegram.link(req.user.sub);
  }

  @Get('status')
  @Header('Cache-Control', 'no-store')
  status(@Req() req: SessionRequest) {
    return this.telegram.status(req.user.sub);
  }

  @Delete('link')
  @HttpCode(204)
  unlink(@Req() req: SessionRequest) {
    return this.telegram.unlinkUser(req.user.sub);
  }
}

@Public()
@UseGuards(BotSecretGuard)
@ApiHeader({ name: 'X-Bot-Internal-Secret', required: true })
@Controller('internal/telegram')
export class InternalTelegramController {
  constructor(private readonly telegram: TelegramService) {}

  @Post('confirm')
  @HttpCode(204)
  confirm(@Body() body: ConfirmDto) {
    return this.telegram.confirm(body);
  }

  @Post('unlink')
  @HttpCode(204)
  unlink(@Body() body: ChatDto) {
    return this.telegram.unlinkChat(body.chatId);
  }

  @Post('status')
  @HttpCode(200)
  status(@Body() body: ChatDto) {
    return this.telegram.chatStatus(body.chatId);
  }
}
