import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BotSecretGuard } from './bot-secret.guard';
import { InternalTelegramController, TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';
import { TelegramTokenStore } from './telegram-token-store';

@Module({
  imports: [ConfigModule],
  controllers: [TelegramController, InternalTelegramController],
  providers: [TelegramService, TelegramTokenStore, BotSecretGuard],
})
export class TelegramModule {}
