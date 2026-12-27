# Swarmhouse

Платформа управления роботами на симулируемом складе: 2D-карта, роботы, очередь заданий, диспетчерская в real time. Полное ТЗ — [docs/SPEC.md](docs/SPEC.md).

## Требования

- **Node.js 22** (версия в [.nvmrc](.nvmrc): `nvm use` / `fnm use`). Рекомендуется свежий 22.x.
- **pnpm 10** — версия зафиксирована в `packageManager`, ставится через Corepack: `corepack enable`.
- **Docker** с Docker Compose — для PostgreSQL.

## Быстрый старт

### Проверка Telegram-бота

Все команды выполняются из корня репозитория. Запустите Docker Desktop. Для первой проверки создайте своего тестового бота командой `/newbot` в чате с `@BotFather`. Один токен должен использовать только один запущенный экземпляр бота, в том числе у других участников команды.

Если корневого `.env` ещё нет, скопируйте [.env.example](.env.example) в `.env`. Заполните `TELEGRAM_BOT_TOKEN` токеном от BotFather и `TELEGRAM_BOT_USERNAME` именем этого же бота без `@`. Для `BOT_INTERNAL_SECRET` и `JWT_ACCESS_SECRET` сгенерируйте два отдельных значения (выполните команду дважды):

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Секреты храните в локальном `.env`. Выберите один из двух режимов запуска.

**Вариант 1 — всё в Docker.** Освободите порт 3000 и запустите:

```bash
docker compose --profile telegram up --build -d --wait
```

Проверить сервисы можно командой `docker compose --profile telegram ps`, посмотреть ошибки — `docker compose --profile telegram logs --tail 50 api bot`. Для остановки с сохранением данных выполните `docker compose --profile telegram down`.

**Вариант 2 — через pnpm.** В корневом `.env` укажите `REDIS_URL=redis://localhost:6379` (при стандартном порте) даже при `CACHE_DRIVER=memory`. Если запускали первый вариант, сначала остановите его. В первом терминале:

```bash
corepack enable
pnpm install
pnpm dev
```

Когда API запустится, откройте второй терминал:

```bash
pnpm --filter @robots/bot build
pnpm --filter @robots/bot start
```

**Что проверить в каждом режиме**

1. Войдите в Swarmhouse на http://localhost:3000 и откройте профиль. Нажмите «Привязать Telegram», перейдите в личный чат и нажмите Start. Бот подтвердит привязку, а после возврата в профиль появится статус с вашим `@username` (или «Telegram привязан», если имени нет).
2. Отправьте `/start` без токена. Бот должен сообщить, что аккаунт уже привязан, и подсказать, как его отвязать.
3. Нажмите «Отвязать» **в профиле**. Статус изменится на «Telegram не привязан», а в чат придёт подтверждение отвязки через профиль.
4. Привяжите аккаунт заново и отправьте `/unlink` **в чате**. Бот подтвердит отвязку. Вернитесь на вкладку профиля и проверьте статус. Теперь `/start` должен показать инструкцию по привязке.

### Разработка на хосте

```bash
corepack enable        # один раз: включает pnpm нужной версии
pnpm i                 # зависимости, .env из .env.example, Prisma Client, git-хуки
pnpm dev               # shared (watch) + api + web; Postgres и миграции — сами
```

`pnpm dev` и `pnpm db:migrate` сами поднимают Postgres из `docker-compose.yml` (`predev`/`predb:migrate` → `pnpm docker:up`) и ждут, пока контейнер станет healthy — вручную `docker compose up -d` не нужен. Остановить инфраструктуру: `pnpm docker:down`.

Перед стартом `pnpm dev` применяет ещё не применённые миграции (`prisma migrate deploy`): после переключения ветки достаточно перезапустить `pnpm dev`. Новые миграции он не создаёт и базу не сбрасывает — для этого `pnpm db:migrate`. Если база разошлась с миграциями, `pnpm dev` не стартует: почините её через `pnpm db:migrate`. Тестовые данные — `pnpm db:setup`.

- Frontend: http://localhost:3000
- API: http://localhost:3001/api, Swagger: http://localhost:3001/api/docs.

## Структура

```
apps/
  api/        NestJS + Prisma (PostgreSQL)
  bot/        Telegram-бот на grammY
  web/        Next.js (App Router) + FSD
packages/
  shared/     zod-схемы и типы, общие для api и web (собирается tsup в dist/)
  ui/         UI kit на shadcn/ui + Tailwind (подключается исходниками)
```

## Скрипты (из корня)

| Скрипт                 | Что делает                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`             | Поднимает Postgres и применяет миграции (`predev`), собирает `shared`, запускает `shared` (watch), `api` и `web` |
| `pnpm docker:up`       | `docker compose up -d --wait`: поднять Postgres и дождаться healthy                                              |
| `pnpm docker:down`     | `docker compose down`: остановить инфраструктуру                                                                 |
| `pnpm build`           | Продакшн-сборка всех пакетов                                                                                     |
| `pnpm lint`            | ESLint по всему репозиторию + Steiger (правила FSD) для `apps/web`                                               |
| `pnpm typecheck`       | `tsc --noEmit` во всех пакетах                                                                                   |
| `pnpm test`            | Vitest во всех пакетах                                                                                           |
| `pnpm format`          | Prettier: исправить форматирование (`format:check` — только проверка)                                            |
| `pnpm storybook`       | Storybook на http://localhost:6006: компоненты UI kit и приложения, см. [Storybook](#storybook)                  |
| `pnpm build-storybook` | Статическая сборка Storybook в `apps/web/storybook-static` (запускается в CI)                                    |
| `pnpm db:migrate`      | `prisma migrate dev`: применить миграции, создать новую после правок схемы                                       |
| `pnpm db:generate`     | Перегенерировать Prisma Client                                                                                   |
| `pnpm db:studio`       | Prisma Studio                                                                                                    |

Запуск в одном пакете: `pnpm --filter @robots/api test`, `pnpm --filter @robots/web dev` и т. д.

## Переменные окружения

Один файл `.env` в корне (не коммитится). Шаблон — [.env.example](.env.example); `pnpm i` копирует его в `.env`, если файла ещё нет.

| Переменная                 | По умолчанию                                                     | Кто читает      | Назначение                                                                           |
| -------------------------- | ---------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------ |
| `NODE_ENV`                 | `development`                                                    | api             | Режим работы                                                                         |
| `DATABASE_URL`             | `postgresql://robots:robots@localhost:5432/robots?schema=public` | api, Prisma CLI | Подключение к PostgreSQL (обязательная)                                              |
| `API_PORT`                 | `3001`                                                           | api             | Порт бэкенда                                                                         |
| `CACHE_DRIVER`             | нет, обязателен: `memory` или `redis`                            | api             | Какой адаптер кэша создать                                                           |
| `CACHE_MEMORY_MAX_ENTRIES` | нет, обязателен для `memory`                                     | api             | Лимит записей process-local кэша                                                     |
| `REDIS_URL`                | нет, обязателен для `redis`                                      | api             | Адрес клиента кэша; health пингует его только в этом режиме. В ошибках не печатается |
| `CACHE_KEY_PREFIX`         | нет, обязателен для `redis`                                      | api             | Префикс ключей Redis                                                                 |
| `API_INTERNAL_URL`         | `http://localhost:3001`                                          | web (сервер)    | Куда Next проксирует `/api/*`                                                        |
| `POSTGRES_USER`            | `robots`                                                         | docker compose  | Пользователь БД                                                                      |
| `POSTGRES_PASSWORD`        | `robots`                                                         | docker compose  | Пароль БД                                                                            |
| `POSTGRES_DB`              | `robots`                                                         | docker compose  | Имя БД                                                                               |
| `POSTGRES_PORT`            | `5432`                                                           | docker compose  | Порт БД на хосте                                                                     |

Окружение `api` проверяется при старте zod-схемой ([apps/api/src/config/env.ts](apps/api/src/config/env.ts)): с некорректными значениями приложение не запустится. Новую переменную добавляем в схему, в `.env.example` и в эту таблицу.

`CACHE_DRIVER=memory` не открывает Redis: `GET /health` не вызывает PING и не содержит поле `redis`. При `redis` health проверяет тот же клиент, которым пользуется кэш. Если повторные подключения этого клиента исчерпаны, процесс нужно перезапустить.

## Договорённости

### Общие

- **Контракты — в `packages/shared`.** Zod-схема описывает запрос или ответ один раз: `api` валидирует по ней, `web` выводит из неё типы и проверяет формы. Версия zod одна на весь репозиторий (`catalog:` в [pnpm-workspace.yaml](pnpm-workspace.yaml)).
- **`shared` импортируется собранным** (`dist/`). В `pnpm dev` правки в `packages/shared/src` (включая новые файлы) пересобирают `dist`, после чего `api` перезапускается (nodemon следит за `packages/shared/dist`), а `web` подхватывает изменения сам. `typecheck` и `test` собирают `shared` перед запуском.
- **Ошибки API — всегда `ApiError`** `{ code, message, details? }` из `shared`. `details` — массив `{ path, message }` для ошибок валидации.
- Git: trunk-based, в `main` только через PR с ревью. На pre-commit работает lint-staged (ESLint + Prettier), на PR — CI: lint → typecheck → test → build → build-storybook.

### Бэкенд

- Глобальный префикс `/api`.
- **Один способ валидации:** DTO через `createZodDto(схема из shared)` — глобальный `ZodValidationPipe` проверит запрос, Swagger возьмёт схему. Образец — [apps/api/src/example](apps/api/src/example) (удалить с первой настоящей фичей).
- **Один `PrismaService`** на приложение: `PrismaModule` глобальный, в модулях фич его не объявляем.
- Глобальный фильтр приводит к `ApiError` любую ошибку: zod → `400 VALIDATION_ERROR` с полями, `HttpException` → её статус, всё остальное → `500 INTERNAL_ERROR` без деталей (подробности в логе).

### Фронтенд

- **Данные с сервера хранятся в TanStack Query.** Не копируем их в Zustand или `useState`: клиентские сторы — только для состояния интерфейса.
- **FSD:** роутинг Next — в `apps/web/app` (файлы там только реэкспортируют страницы), слои FSD — в `apps/web/src`. Папка `apps/web/pages` пустая намеренно, не удалять. Алиас `@/` → `src/`. Нарушения слоёв ловит Steiger (`pnpm lint`).
- **Запросы — только через `http` из `@/shared/api`**, путь без префикса: `http('/health')`. Браузер ходит на `/api/*`, Next проксирует в бэкенд. При ошибке клиент бросает `HttpError` с `ApiError` внутри.
- **Ошибки мутаций показываются тостом автоматически.** Если компонент обрабатывает ошибку сам: `useMutation({ meta: { silent: true } })`.
- **Компоненты — из `@robots/ui`**, минимум стилей по месту. Тема (CSS-переменные) — в [packages/ui/src/styles/theme.css](packages/ui/src/styles/theme.css).

## Storybook

Один Storybook на весь фронтенд: он живёт в `apps/web` (фреймворк `@storybook/nextjs`) и собирает истории и UI kit, и приложения. Стили те же, что в приложении: `apps/web/src/app/styles/globals.css` (Tailwind + тема shadcn из `@robots/ui/theme.css`).

```bash
pnpm storybook         # dev-сервер, http://localhost:6006
pnpm build-storybook   # статическая сборка, её же проверяет CI
```

**Где писать истории — рядом с компонентом, файл `*.stories.tsx`:**

- UI kit: `packages/ui/src/components/button.stories.tsx`. Типы — из `@storybook/react` (кит не зависит от Next), в сайдбаре — раздел **UI Kit**.
- Приложение: в слайсе FSD рядом с компонентом, например `apps/web/src/entities/warehouse/ui/warehouse-card.stories.tsx`. Типы — из `@storybook/nextjs`, `title` повторяет слой: `Entities/…`, `Features/…`, `Widgets/…`, `Pages/…`.

Истории проходят ESLint (с `eslint-plugin-storybook`), Prettier и Steiger (правила FSD), как обычный код. Тексты в историях можно писать литералами — правило i18n на них не действует.

Что уже настроено в [apps/web/.storybook/preview.tsx](apps/web/.storybook/preview.tsx):

- провайдеры приложения: next-intl, тексты UI kit, свой TanStack Query на каждую историю, `Toaster`;
- тулбар: язык (`ru`/`en`) и тема (светлая/тёмная — класс `.dark`);
- аддоны: Docs (страница **Docs** для каждого компонента), Controls, Actions, Interactions (`play`-функции и `storybook/test`), Accessibility;
- сессия: `parameters: { session: 'authenticated' }` (по умолчанию — гость);
- моки API через MSW: `parameters: { msw: [http.get('*/api/warehouses', () => HttpResponse.json(...))] }`. Запрос к `/api/*` без обработчика получает 501 — истории не ходят в настоящий бэкенд;
- `next/navigation` мокается Storybook: адрес и query — через `parameters.nextjs.navigation`.

## Права на склад

HTTP использует Bearer access JWT (401 при отсутствии или ошибке токена). Каждый вошедший пользователь может создать склад и становится его OWNER. Список содержит только склады текущего пользователя. OWNER и OBSERVER могут читать склад и карту. Переименование, удаление и операции карты требуют OWNER (403 для OBSERVER). Для чужого и отсутствующего ресурса ответ одинаков — 404. При устаревшей версии карты владелец получает 409. Для подключения к Socket.IO передайте access JWT в `auth.token`. [Протокол событий](docs/warehouse-realtime.md).

Для складов, созданных до миграции, требуется подтверждённое соответствие складов и владельцев. До заполнения членств они скрыты.
