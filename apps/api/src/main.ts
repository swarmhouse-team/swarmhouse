import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { ROBOT_ENGINE_VERSION } from '@robots/simulation';

import { AppModule } from './app.module';
import type { Env } from './config/env';
import { AppSocketIoAdapter } from './common/socket/app-socket-io.adapter';
import { readSocketAllowedOrigins } from './common/socket/socket-server.options';

const GLOBAL_PREFIX = 'api';

async function bootstrap(): Promise<void> {
  // abortOnError: false — при ошибке инициализации (DI и т. п.) Nest бросает исключение,
  // а не завершает процесс сам: все отказы старта проходят через один catch внизу файла.
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.use(cookieParser());
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.enableShutdownHooks();
  app.useWebSocketAdapter(
    new AppSocketIoAdapter(
      app,
      readSocketAllowedOrigins(
        config.get('NODE_ENV', { infer: true }),
        process.env.WAREHOUSE_SOCKET_ORIGINS,
      ),
    ),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Robots API')
    .setDescription('Платформа управления роботами на симулируемом складе')
    .setVersion('0.0.0')
    .addBearerAuth()
    .addCookieAuth('refresh_token')
    .build();
  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, swaggerConfig));
  SwaggerModule.setup(`${GLOBAL_PREFIX}/docs`, app, document);

  const port = config.get('API_PORT', { infer: true });
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`API: http://localhost:${port}/${GLOBAL_PREFIX}`);
  logger.log(`Swagger: http://localhost:${port}/${GLOBAL_PREFIX}/docs`);
  logger.log(`Robot Engine: v${ROBOT_ENGINE_VERSION}`);
}

// Явно завершаемся с кодом 1: не полагаемся на поведение Node по умолчанию для необработанных
// отказов промисов (с --unhandled-rejections=warn процесс выходил бы с кодом 0).
bootstrap().catch((error: unknown) => {
  new Logger('Bootstrap').error(
    'API не запустился',
    error instanceof Error ? error.stack : String(error),
  );
  process.exit(1);
});
