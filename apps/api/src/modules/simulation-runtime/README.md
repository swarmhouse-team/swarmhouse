# SWARMHOUSE — Simulation Runtime

**Модуль:** `SimulationRuntimeModule` (`@robots/api`) · **Этап:** MVP

Серверное управление симуляцией склада: Start, Pause, Resume, Stop, автоматическое выполнение тиков и хранение состояния в Redis. Симуляция работает независимо от подключения клиента. Вычисления выполняет [@robots/simulation](../../../../../packages/simulation/README.md).

Внутреннее устройство и ограничения описаны в [ARCHITECTURE.md](./ARCHITECTURE.md).

## Быстрый старт

Из корня репозитория (Node.js, pnpm, Docker Engine и Docker Compose должны быть установлены). Для локальной разработки ограничьте публикацию портов PostgreSQL и Redis адресом `127.0.0.1` (например, через локальный Compose override) и убедитесь, что эти порты свободны.

```bash
pnpm install
pnpm build:packages
# Если .env ещё нет и он не был создан при установке:
[ -f .env ] || cp .env.example .env

docker compose up -d
docker compose ps
```

Проверьте `DATABASE_URL`, `JWT_ACCESS_SECRET` и `SIMULATION_REDIS_URL` в корневом `.env`. Для стандартного локального окружения Redis доступен по `redis://localhost:6379`; параметры Runtime перечислены в `.env.example`. Замените шаблонный секрет JWT на собственный; `.env` не коммитьте.

Примените миграции к **локальной основной** базе разработки, указанной в `DATABASE_URL`, и запустите API:

```bash
pnpm --filter @robots/api exec prisma migrate deploy
pnpm --filter @robots/api dev
```

Swagger: <http://localhost:3001/api/docs> (при стандартном `API_PORT=3001`). Получите access JWT через существующий API авторизации, авторизуйтесь в Swagger и используйте UUID склада, которым владеете.

## HTTP API

Все команды требуют `Authorization: Bearer <access JWT>`, права владельца склада и валидный UUID `warehouseId`. Тело запроса не требуется. Базовый путь: `/api/warehouses/:warehouseId/simulation`.

| Метод и суффикс | Действие                              | Ответ `200 OK`                              |
| --------------- | ------------------------------------- | ------------------------------------------- |
| `POST /start`   | Создать или возобновить симуляцию     | `{ warehouseId, runId, status: 'running' }` |
| `POST /pause`   | Приостановить с сохранением состояния | `{ warehouseId, runId, status: 'paused' }`  |
| `POST /stop`    | Остановить и удалить состояние        | `{ warehouseId, status: 'idle' }`           |

Повторный Start в `running` при активном heartbeat,
Pause в `paused` и Stop в `idle` не изменяют жизненный цикл.
Start после Pause сохраняет `runId`; Start после Stop
создаёт новый запуск на актуальной карте.

При обнаружении отсутствующего heartbeat исполнение
переходит в `interrupted`. Для выхода из `error` или
`interrupted` необходимо выполнить Stop, затем Start.
Stop также позволяет владельцу безопасно сбросить
подтверждённо повреждённое состояние.

Недопустимые переходы возвращают `409`.
Недоступный Redis — `503`.

Удаление склада (`DELETE /api/warehouses/:warehouseId`)
разрешено только в `idle`. При незавершённой симуляции
возвращается `409 WAREHOUSE_SIMULATION_ACTIVE`.
Если состояние нельзя достоверно прочитать, удаление
также запрещено. Успешное удаление возвращает `204`.

Полные переходы и коды ошибок приведены в
[ARCHITECTURE.md](./ARCHITECTURE.md#http-api-и-ошибки)
и Swagger.

## Тестирование

Из корня репозитория; для тестов Redis должны быть доступны контейнеры. `SIMULATION_TEST_REDIS_URL` передаётся явно при запуске.

```bash
pnpm --filter @robots/api typecheck
SIMULATION_TEST_REDIS_URL=redis://localhost:6379 pnpm --filter @robots/api exec vitest run src/modules/simulation-runtime
SIMULATION_TEST_REDIS_URL=redis://localhost:6379 pnpm --filter @robots/api test:integration:redis
```

Для HTTP-интеграции с PostgreSQL и Redis один раз создайте отдельную тестовую базу (если её ещё нет):

```bash
docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" robots_test'
```

В корневом `.env` задайте `TEST_DATABASE_URL=postgresql://robots:robots@localhost:5432/robots_test?schema=public` (для стандартных локальных реквизитов). Имя базы должно оканчиваться на `_test`, и база не должна совпадать с основной. Миграции применяются автоматически; тесты очищают таблицы склада в тестовой БД.

```bash
SIMULATION_TEST_REDIS_URL=redis://localhost:6379 pnpm --filter @robots/api exec vitest run \
  --config vitest.integration.config.mts \
  test/integration/simulation-runtime/simulation-http.integration.spec.ts
```

Без `SIMULATION_TEST_REDIS_URL` сценарии, требующие настоящего Redis, могут быть пропущены. Проверяйте число пропущенных тестов.
