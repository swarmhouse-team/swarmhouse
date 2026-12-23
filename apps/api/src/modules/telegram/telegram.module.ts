import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotSecretGuard } from './bot-secret.guard';
import { InternalTelegramController, TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  imports: [ConfigModule],
  controllers: [TelegramController, InternalTelegramController],
  providers: [TelegramService, BotSecretGuard],
})
export class TelegramModule {}
