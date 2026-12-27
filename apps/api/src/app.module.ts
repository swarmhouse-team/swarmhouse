import { CqrsModule } from '@nestjs/cqrs';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AuthModule } from './auth/auth.module';
import { httpProviders } from './common/http/http.providers';
import { validateEnv } from './config/env';
import { ExampleModule } from './example/example.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { WarehouseModule } from './modules/warehouse/warehouse.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { TelegramModule } from './modules/telegram/telegram.module';

@Module({
  imports: [
    CqrsModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Скрипты запускаются из apps/api, общий .env лежит в корне монорепозитория.
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    PrismaModule,
    WarehouseModule,
    TasksModule,
    TelegramModule,
    HealthModule,
    AuthModule,
    ExampleModule,
  ],
  providers: [...httpProviders],
})
export class AppModule {}
