# SWARMHOUSE — Simulation Runtime Architecture

**Модуль:** `SimulationRuntimeModule`
**Расположение:** `apps/api/src/modules/simulation-runtime`
**Этап:** MVP (SWARMHOUSE-67)

## Содержание

- [Назначение и границы](#назначение-и-границы)
- [Архитектурные принципы](#архитектурные-принципы)
- [Структура модуля](#структура-модуля)
- [Модель состояния](#модель-состояния)
- [Жизненный цикл](#жизненный-цикл)
- [Интеграция с Warehouse и движком](#интеграция-с-warehouse-и-движком)
- [SimulationRunner](#simulationrunner)
- [Redis Store и конкурентный доступ](#redis-store-и-конкурентный-доступ)
- [Несколько экземпляров API и Pub/Sub](#несколько-экземпляров-api-и-pubsub)
- [HTTP API и ошибки](#http-api-и-ошибки)
- [Конфигурация](#конфигурация)
- [Graceful Shutdown](#graceful-shutdown)
- [Тестирование](#тестирование)
- [Гарантии и ограничения MVP](#гарантии-и-ограничения-mvp)
- [Будущие улучшения](#будущие-улучшения)

Инструкция по запуску: [README.md](./README.md).

## Назначение и границы

Simulation Runtime — серверный модуль NestJS, управляющий жизненным циклом симуляции конкретного склада. Он связывает Warehouse, независимый движок `@robots/simulation`, Redis и HTTP API.

Runtime отвечает за:

- авторизованные команды Start, Pause и Stop (Start из `paused` означает Resume);
- получение карты склада и создание начального состояния движка;
- хранение и восстановление текущего состояния из Redis;
- запуск, остановку и планирование серверных тиков;
- координацию операций между экземплярами API;
- обработку ошибок хранения и критических ошибок движка.

Runtime не реализует маршрутизацию, распределение заданий или правила движения роботов. Эти операции принадлежат [движку](../../../../../packages/simulation/README.md). PostgreSQL хранит данные Warehouse; Redis хранит текущее состояние запуска, а не историю тиков. Клиент не управляет временем симуляции и не обязан оставаться подключённым.

На данном этапе публичный HTTP API ограничен Start/Pause/Stop. Отдельное чтение состояния, команды `CREATE_TASK`, `FAULT_ROBOT`, `RESTORE_ROBOT` на серверной границе и трансляция состояния или событий движка на frontend в этот блок не входят. Наличие `dispatch()` в движке не означает, что эти операции уже подключены к Runtime API.

## Архитектурные принципы

- Один текущий запуск на `warehouseId`; разные склады имеют независимые циклы и блокировки.
- Redis — источник актуального состояния запуска. Runner не поддерживает отдельную постоянную копию `SimulationState`.
- Движок синхронный, не знает о NestJS, Redis, HTTP или реальном времени. Используются только его корневые публичные экспорты.
- Application определяет порты и правила жизненного цикла; Infrastructure реализует хранение, исполнение и уведомления. Presentation не содержит бизнес-логики.
- Каждое изменение записи выполняется под распределённой блокировкой с проверкой token и identity при CAS (Compare-And-Set).
- Уведомления Pub/Sub — вспомогательный механизм, а не источник истины.
- Zod-схемы описывают публичные и сериализуемые контракты; типы выводятся из схем. Ошибки используют общий `ApplicationError`.

### Направления зависимостей

Стрелка обозначает зависимость одного слоя или компонента от другого. Composition root связывает реализации с портами через Nest DI.

```mermaid
flowchart TD
    Module[SimulationRuntimeModule] --> HTTP[Presentation / HTTP]
    Module --> App[Application]
    Module --> Infra[Infrastructure]
    HTTP --> App
    HTTP --> Shared["@robots/shared"]
    HTTP --> Common[Common auth / HTTP]
    App --> Domain[Domain]
    App --> Warehouse[Warehouse application API]
    App --> Engine["@robots/simulation"]
    App --> CommonApp[Common application ports / errors]
    Infra --> App
    Infra --> Domain
    Infra --> Engine
    Infra --> CommonApp
    Infra --> Redis[(Redis)]
    Domain --> Shared
    Domain --> Engine
    Domain --> Zod
```

Warehouse предоставляет `WarehouseAccess` и `GetWarehouseMap`. Модуль Runtime импортирует WarehouseModule, а не его Prisma-репозитории напрямую. Общий HTTP-фильтр не зависит от классов ошибок SimulationRuntime.

## Структура модуля

```text
simulation-runtime/
├── application/
│   ├── commands/
│   │   ├── start-simulation/
│   │   ├── pause-simulation/
│   │   ├── stop-simulation/
│   │   └── index.ts
│   ├── errors/
│   │   ├── simulation-application-error-code.ts
│   │   ├── simulation-application.error.ts
│   │   ├── simulation-busy.error.ts
│   │   ├── simulation-initialization.error.ts
│   │   ├── simulation-invalid-transition.error.ts
│   │   ├── simulation-runner-start.error.ts
│   │   ├── simulation-state-conflict.error.ts
│   │   ├── simulation-state-corrupt.error.ts
│   │   ├── simulation-store-unavailable.error.ts
│   │   └── index.ts
│   ├── mapping/
│   │   └── warehouse-map.mapper.ts
│   ├── ports/
│   │   ├── simulation-state.store.ts
│   │   ├── simulation-runner.port.ts
│   │   ├── simulation-execution-events.publisher.ts
│   │   └── index.ts
│   └── services/
│       ├── simulation-lock.service.ts
│       ├── execute-store-operation.ts
│       └── index.ts
├── domain/
│   └── simulation-run.ts
├── infrastructure/
│   ├── redis/
│   │   ├── connection/
│   │   ├── state-store/
│   │   ├── pub-sub/
│   │   └── index.ts
│   └── runner/
│       ├── simulation-runner.ts
│       └── simulation-owner-instance-id.ts
├── presentation/
│   └── http/
│       ├── simulation.controller.ts
│       └── simulation-http.dto.ts
├── simulation-runtime.module.ts
├── README.md
└── ARCHITECTURE.md
```

Тесты в схеме не показаны. Unit- и HTTP-тесты расположены рядом с соответствующими компонентами. Redis-интеграционный тест находится в корне модуля; HTTP-интеграция с PostgreSQL и Redis — в `apps/api/test/integration/simulation-runtime/`.

### Ответственность компонентов

| Компонент                                                | Ответственность                                               |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| `StartSimulation` / `PauseSimulation` / `StopSimulation` | Авторизация, переходы статусов, согласование Store и Runner   |
| `SimulationStateStore`                                   | Порт чтения, блокировки, CAS и освобождения блокировки        |
| `SimulationLockService`                                  | Ожидание блокировки для пользовательских команд               |
| `executeStoreOperation`                                  | Приведение ошибок чтения/записи к application errors          |
| `SimulationRunnerPort`                                   | Запуск и остановка локального исполнения по identity          |
| `SimulationExecutionEventsPublisher`                     | Порт уведомления об остановленном исполнении                  |
| `warehouse-map.mapper.ts`                                | Преобразование snapshot склада во входную конфигурацию движка |
| `simulation-run.ts`                                      | Схемы и типы сохранённого запуска                             |
| `RedisSimulationStateStore`                              | Сериализация, проверка данных, Lua CAS и блокировки           |
| Redis Connection                                         | Получение и закрытие Redis-подключений                        |
| Redis Publisher / Subscriber                             | Межпроцессное уведомление и восстановление подписки           |
| `SimulationRunner`                                       | Серверные таймеры, тики, обработка ошибок движка              |
| `SimulationController`                                   | HTTP-граница и описание Swagger                               |

`SimulationRuntimeModule` — composition root. Он импортирует ConfigModule и WarehouseModule, регистрирует use cases, контроллер и инфраструктуру. Реализации портов связываются через DI; `SimulationRunnerPort` использует тот же singleton Runner. ID экземпляра API генерируется один раз на контекст приложения. Для идентификаторов используется общий `IdGenerator` (реализация `UuidV7IdGenerator`), для журналирования — общий `LoggerPort`. Модуль экспортирует `SimulationStateStore`.

## Модель состояния

Публичные статусы определяются `simulationStatusSchema` в `packages/shared/src/contracts/simulation-runtime.ts`. Внутренняя `simulationRunStatusSchema` выводится из неё через `.exclude(['idle'])`.

| Статус    | Запись в Redis | Значение                                                       |
| --------- | -------------- | -------------------------------------------------------------- |
| `idle`    | Нет            | Текущего запуска нет                                           |
| `running` | Да             | Запуск находится в статусе исполнения                          |
| `paused`  | Да             | Время остановлено, состояние сохранено                         |
| `error`   | Да             | Критическая ошибка движка, сохранён последний корректный state |

`running` — сохранённый статус, а не доказательство того, что процесс-владелец жив и выполняет тики. После аварии статус может остаться `running` без активного Runner.

Структура `SimulationRun` (схематично, фактические типы выводятся из Zod):

```ts
type RunBase = {
  id: string;
  warehouseId: string;
  state: SimulationState;
};

type SimulationRun = Readonly<
  RunBase &
    (
      | { status: 'running'; executionId: string; ownerInstanceId: string }
      | { status: 'paused' }
      | { status: 'error'; error: { code: string; message: string; tick: number } }
    )
>;
```

### Идентификаторы

| Поле                  | Назначение                                                | Когда изменяется                       |
| --------------------- | --------------------------------------------------------- | -------------------------------------- |
| `warehouseId`         | Идентификатор склада                                      | Не меняется в рамках запуска           |
| `id` (`runId` в HTTP) | Идентификатор запуска                                     | Новый Start из `idle`                  |
| `executionId`         | Идентификатор периода активного исполнения                | Start из `idle` или Resume из `paused` |
| `ownerInstanceId`     | Идентификатор экземпляра API, исполняющего текущий период | При назначении владельца исполнения    |
| lock token            | Идентификатор конкретного захвата блокировки              | Каждый новый захват/попытка захвата    |

`ownerInstanceId` не является идентификатором пользователя. `executionId` и `ownerInstanceId` существуют только у `running`. При Pause оба поля удаляются. `idle` не является вариантом `SimulationRun` и не сохраняется как JSON.

Пример:

```text
idle
  → Start:  run A, execution 1, tick 0
  → Step:   run A, execution 1, tick 42
  → Pause:  run A, tick 42
  → Resume: run A, execution 2, tick 42
  → Stop:   no record (idle)
  → Start:  run B, execution 3, tick 0
```

При критической ошибке тика `error.tick` обозначает номер неудавшегося тика (`state.tick + 1`), а `state` остаётся последним корректным состоянием. Ошибка отдельного робота (`fault`), блокировка маршрута или невыполнимое задание не равнозначны ошибке всего запуска.

### Валидация состояния

`simulationRunSchema` — строгий discriminated union по `status`. Вложенное состояние проверяется публичной `simulationStateSchema` из `@robots/simulation`. Внутренние идентификаторы проверяются как непустые строки; публичные HTTP-идентификаторы — UUID. В рабочем приложении идентификаторы создаются соответствующими генераторами.

При чтении проверяются JSON, структура и совпадение `warehouseId` с ключом запроса. Нарушение приводит к `SimulationStateCorruptError`, а не к `idle`. Схема проверяет структуру и локальные ограничения, но не все инварианты движка. Миграция ранее сохранённых состояний несовместимого формата не реализована.

## Жизненный цикл

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> running: Start
    running --> paused: Pause
    paused --> running: Start (Resume)
    running --> error: Critical step failure
    running --> idle: Stop
    paused --> idle: Stop
    error --> idle: Stop
    running --> running: Start (no-op)
    paused --> paused: Pause (no-op)
    idle --> idle: Stop (no-op)
```

| Текущий статус | Start        | Pause              | Stop           |
| -------------- | ------------ | ------------------ | -------------- |
| `idle`         | Новый запуск | 409                | No-op          |
| `running`      | No-op        | Сохранить `paused` | Удалить запись |
| `paused`       | Resume       | No-op              | Удалить запись |
| `error`        | 409          | 409                | Удалить запись |

Все команды сначала выполняют `WarehouseAccess.requireOwner`, в том числе идемпотентные. Затем захватывают блокировку и читают актуальное состояние.

### Start из idle

1. Под блокировкой получить актуальный snapshot карты через `GetWarehouseMap`.
2. Преобразовать snapshot и конфигурацию Runtime в `SimulationInitConfig`.
3. Вызвать `createSimulation()`. При ожидаемой ошибке инициализации не создавать запуск.
4. Сгенерировать `runId` и `executionId`, сформировать `running` с текущим `ownerInstanceId`.
5. Сохранить запись через CAS с ожидаемым отсутствием запуска.
6. Только после подтверждённого `applied` вызвать локальный `Runner.start()` под блокировкой.
7. Освободить блокировку и вернуть результат команды.

Start из `paused` сохраняет `runId`, полный `state` и `state.config`, не перечитывает карту, но создаёт новый `executionId` и назначает экземпляр-владелец. Start из `running` не запускает второй Runner и не выполняет takeover.

```mermaid
sequenceDiagram
    participant C as Controller
    participant U as StartSimulation
    participant W as Warehouse
    participant S as Redis Store
    participant E as Simulation Engine
    participant R as Runner
    C->>U: execute(warehouseId, actorUserId)
    U->>W: requireOwner
    U->>S: acquire lock / get
    U->>W: get current map (idle)
    U->>E: createSimulation(config)
    E-->>U: initial state
    U->>S: CAS(null, running)
    S-->>U: applied
    U->>R: start(execution)
    U->>S: release lock
    U-->>C: warehouseId, runId, running
```

Если запись подтверждена, но `Runner.start()` выбрасывает ошибку, возвращается `SimulationRunnerStartError`; запись может остаться `running`. Если результат CAS неизвестен из-за сетевой ошибки, Runner не запускается. Автоматический rollback или replay в этих ситуациях не выполняется.

### Pause и Stop

При Pause из `running` сохраняется последний прочитанный под блокировкой `state`, статус становится `paused`, execution/owner удаляются. При Stop из `running`, `paused` или `error` запись удаляется через CAS.

Для переходов из `running` после подтверждённого CAS предпринимается локальный `Runner.stop()` по полной identity прежнего исполнения под блокировкой. После попытки освобождения блокировки публикуется `SIMULATION_EXECUTION_STOPPED`. Ошибка остановки или публикации не отменяет подтверждённый переход. Публикация ожидается вне критической секции и может добавить задержку HTTP-ответу.

Повторные команды не создают новую запись и не публикуют лишние уведомления. Ответ описывает результат собственной операции, а не гарантированно самый свежий статус после других конкурентных запросов.

## Интеграция с Warehouse и движком

`WarehouseAccess.requireOwner(warehouseId, actorUserId)` проверяет membership и роль владельца. Отсутствие membership скрывает существование склада через `WarehouseNotFoundError`; роль observer не даёт права управления и приводит к `WarehouseForbiddenError`.

`GetWarehouseMap` возвращает snapshot карты и её версию. Runtime использует snapshot при новом запуске; версия карты в `SimulationRun` отдельно не сохраняется. Mapper преобразует:

| Warehouse snapshot                  | Вход движка                                   |
| ----------------------------------- | --------------------------------------------- |
| Размеры и препятствия               | `GridConfig.width`, `height`, `obstacles`     |
| Станции с `id`, `x`, `y`            | `StationConfig` с `id`, `position`            |
| Роботы с `id`, `name`, `x`, `y`     | `RobotConfig` с начальной и домашней позицией |
| Нет сохранённого направления робота | `initialDirection` и `homeDirection` = `UP`   |

Mapper не вычисляет `serviceCells` и не добавляет физические клетки станций к препятствиям. Это выполняет `createSimulation()` внутри движка. Новый запуск начинается с `tick = 0`, актуальной карты и начального состояния роботов. Во время запуска геометрия симуляции остаётся фиксированной; Resume не подменяет её текущей картой из PostgreSQL. Политика редактирования или удаления склада при активном запуске отдельно не согласована.

## SimulationRunner

Runner — singleton на Nest application context. Для каждого склада хранится локальная запись с identity исполнения и одним запланированным таймером. Постоянной копии состояния движка нет.

```ts
type SimulationExecution = Readonly<{
  warehouseId: string;
  id: string;
  executionId: string;
  ownerInstanceId: string;
}>;
```

`start(execution)` регистрирует исполнение, принадлежащее текущему экземпляру API. Повторный запуск с той же полной identity — no-op. Новый период исполнения заменяет прежнюю локальную запись этого склада. `stop(execution)` отменяет только совпадающее исполнение. Старый callback не должен отменять новый запуск или планировать ему таймеры.

### Модель времени

Используется рекурсивный `setTimeout`, не `setInterval`. Первый тик выполняется после `SIMULATION_TICK_INTERVAL_MS` (по умолчанию 1000 мс). После успешного тика задержка рассчитывается по монотонному времени `performance.now()`:

```text
nextDelay = max(0, tickIntervalMs - elapsedMs)
```

В `elapsedMs` входит попытка выполнения тика с операциями хранения и освобождением блокировки. Пропущенные тики не накапливаются. При долгом синхронном `step()` цикл замедляется; точное соответствие реальному времени не гарантируется. Синхронный расчёт также может задерживать другие запросы в том же Node.js-процессе.

### Протокол одного тика

```mermaid
flowchart TD
    A[Timer callback] --> B{Local execution current?}
    B -- No --> X[Stop local cycle]
    B -- Yes --> C[Acquire lock with new token]
    C --> D[Read current run under lock]
    D --> E{Running and matching identity?}
    E -- No --> F[Release lock and stop]
    E -- Yes --> G[Engine step]
    G --> H[Build next running or error run]
    H --> I[CAS expected identity and token]
    I --> J[Release lock in finally]
    J --> K[Schedule next tick, retry or stop]
```

Схема показывает основной поток; занятая блокировка, недоступность Redis и отмена обрабатываются отдельно. Актуальность локального исполнения повторно проверяется после асинхронных границ и перед сохранением результата. Следующий таймер планируется только после завершения текущего цикла и попытки освобождения блокировки.

При успешном `step()` сохраняется новое состояние. При критической ошибке движка формируется `error` с исходным состоянием. Только подтверждённый CAS считается принятым изменением. События `step()` в текущем Runtime не публикуются на frontend и не сохраняются в журнале.

### Реакция на ошибки

| Ситуация                                       | Реакция Runner                                           |
| ---------------------------------------------- | -------------------------------------------------------- |
| Lock busy                                      | Новая попытка через 100 мс                               |
| CAS `lock-lost`                                | Повтор через 100 мс с новым захватом, чтением и расчётом |
| CAS `conflict`                                 | Остановка локального исполнения                          |
| Нет записи, не `running` или другая identity   | Остановка без дальнейших тиков                           |
| Временная ошибка Redis (acquire/read/write)    | Повтор через 1000 мс с новым чтением                     |
| `SimulationStateCorruptError`                  | Логирование и остановка локального исполнения            |
| Неуспешный `step()` (CORE)                     | Попытка сохранить `error` с кодом движка                 |
| Неуспешный `step()` (ORCHESTRATOR)             | Попытка сохранить `error` с `ORCHESTRATOR_ERROR`         |
| Исключение из `step()`                         | Попытка сохранить `error` с `ENGINE_EXCEPTION`           |
| Подтверждённая запись `error`                  | Остановка локального исполнения                          |
| Ошибка освобождения lock                       | Логирование; подтверждённый результат не откатывается    |
| Неожиданная ошибка вне обычного протокола тика | Логирование и остановка локального цикла                 |

Повтор операции после ошибки хранилища не означает повторную запись старого результата. Состояние сначала перечитывается. При недоступном Redis нельзя гарантировать сохранение статуса `error`.

## Redis Store и конкурентный доступ

### Структура ключей

При стандартном `SIMULATION_KEY_PREFIX=simulation-runtime:`:

| Ключ                                              | Содержимое                          |
| ------------------------------------------------- | ----------------------------------- |
| `simulation-runtime:warehouse:<warehouseId>:run`  | Один JSON `SimulationRun`           |
| `simulation-runtime:warehouse:<warehouseId>:lock` | Уникальный token с TTL              |
| `simulation-runtime:execution-events`             | Pub/Sub канал (не запись состояния) |

Префикс позволяет изолировать окружения. Ключи запуска не имеют TTL; Pause не ограничен временем жизни lock. Stop удаляет запись, поэтому следующий Start создаёт симуляцию заново. История тиков и долговременное восстановление состояния в PostgreSQL отсутствуют.

### Порт хранилища

```ts
abstract class SimulationStateStore {
  abstract get(warehouseId: string): Promise<SimulationRun | null>;
  abstract tryAcquire(warehouseId: string, token: string): Promise<boolean>;
  abstract release(warehouseId: string, token: string): Promise<boolean>;
  abstract compareAndSet(
    warehouseId: string,
    lockToken: string,
    expected: SimulationRunIdentity | null,
    next: SimulationRun | null,
  ): Promise<'applied' | 'conflict' | 'lock-lost'>;
}
```

Обычный `get()` допускает чтение для наблюдения и тестов; изменяющие операции обязаны использовать протокол блокировки и CAS. Безусловные SET/DEL записи запуска вне протокола не допускаются.

### Блокировка

Захват: `SET lockKey token PX lockTtlMs NX`. Освобождение — Lua-скрипт, удаляющий ключ только при совпадении token. Старый release не должен удалить чужую новую блокировку.

`SimulationLockService` используется пользовательскими командами: при занятой блокировке повторяет захват со свежим token каждые 100 мс, с бюджетом ожидания 10 секунд. Поздний успешный захват после бюджета освобождается без выполнения команды. Это не жёсткий HTTP timeout. Runner использует собственную политику повторных попыток, не удерживает блокировку между тиками.

### Compare-And-Set

Lua CAS атомарно проверяет token блокировки, затем ожидаемую identity записи:

- `expected = null`: запись должна отсутствовать;
- для существующей записи: должны совпадать `id` и `status`;
- для `running` дополнительно проверяются `executionId` и `ownerInstanceId`.

При совпадении выполняется SET нового JSON или DEL при `next = null`. Возвращается `applied`, `conflict` или `lock-lost`. Ошибка Redis не подменяется одним из этих результатов.

Версия записи или tick не участвуют в identity: протокол предполагает одну изменяющую операцию на один захваченный token. Повторно использовать token для других операций, переносить старый результат на новую блокировку и автоматически повторять неподтверждённую запись нельзя.

### TTL — компромисс MVP

`SIMULATION_LOCK_TTL_MS=10000` защищает от вечной блокировки после падения процесса. При истечении lease устаревшие CAS и release отклоняются проверками token/identity.

Однако если синхронный `step()` выполняется дольше TTL, другой экземпляр API может захватить lock и начать новую операцию, пока прежний процесс ещё вычисляет старый тик. CAS не позволит устаревшему результату перезаписать новое состояние, но **не гарантирует физического отсутствия перекрывающихся вычислений**. Абсолютное требование неперекрытия тиков при всех сбоях не доказано. Renewal/heartbeat, fencing на уровне дополнительных внешних эффектов и отдельный worker в MVP не реализованы. Вопрос TTL отложен до обсуждения с командой.

### Pause/Stop во время тика

При действующем lock команда ждёт освобождения критической секции, затем читает последнее сохранённое состояние. Синхронный `step()` не прерывается. После подтверждённого перехода прежнее исполнение не должно сохранять новый тик. При истечении TTL возможен расчёт старого тика, но его устаревшая запись отклоняется. Строгого приоритета ожидающей HTTP-команды перед следующим тиком и гарантии мгновенной остановки нет.

## Несколько экземпляров API и Pub/Sub

Каждый экземпляр API имеет собственный Runner и уникальный `ownerInstanceId`. Для конкретного склада право активного исполнения определяется сохранённой identity `running`. Start из `paused` может быть обработан другим экземпляром, который становится новым владельцем исполнения.

### Событие остановки

```ts
type SimulationExecutionStoppedEvent = {
  type: 'SIMULATION_EXECUTION_STOPPED';
  warehouseId: string;
  id: string;
  executionId: string;
  ownerInstanceId: string;
};
```

Это внутреннее инфраструктурное уведомление, не событие движка и не WebSocket-событие клиента. Publisher отправляет его только после подтверждённого перехода из `running` и попытки освобождения lock. Subscriber использует отдельное Redis-подключение, проверяет канал, строгую Zod-схему и `ownerInstanceId`, игнорирует неподходящие сообщения. Runner останавливает только соответствующую полную identity, поэтому запоздавшее событие старого исполнения не отменяет новый Resume.

```mermaid
sequenceDiagram
    participant A as API A / Runner
    participant R as Redis
    participant B as API B / Pause
    B->>R: acquire / read running A
    B->>R: CAS running to paused
    R-->>B: applied
    B->>R: release lock
    B->>R: publish execution stopped
    R-->>A: stopped event (best effort)
    A->>A: stop matching execution
    Note over A,R: If event is missed, next tick checks Redis identity
```

Pub/Sub — best effort: события могут быть потеряны или продублированы. Следующий callback проверяет состояние Redis даже при отсутствии уведомления. CAS остаётся обязательным.

### Подключения и восстановление подписки

Обычное соединение Store/Publisher получает клиент лениво. Subscriber использует отдельный клиент, потому что режим подписки отделён от обычных команд. Подключение и подписка Subscriber не блокируют запуск API.

- Обычный клиент: ограниченные повторные подключения и таймауты команд, offline queue и автоматическая повторная отправка неподтверждённых команд отключены.
- Subscriber: автоматическая переподписка библиотеки отключена; повторное подключение выполняет ioredis, повторную подписку контролирует модуль.
- Ошибка SUBSCRIBE: backoff 1/2/4/8/16/30 секунд, максимум 30 секунд; один таймер повтора.
- `close` отменяет текущую сессию подписки и retry-таймер. Следующий `ready` создаёт новую сессию и сразу пытается подписаться.
- Старые завершения Promise игнорируются при смене сессии или уничтожении Subscriber.
- Успешная подписка останавливает retry. При закрытии модуля удаляются обработчики и закрывается соединение.

Восстановление соединения и подписки не означает восстановление исполнения после падения процесса. Если запись осталась `running` без Runner, текущий MVP требует ручной Stop → Start.

## HTTP API и ошибки

Контроллер расположен в `presentation/http/simulation.controller.ts`, зарегистрирован в `SimulationRuntimeModule`. NestJS глобально добавляет префикс `api`.

| Метод | Путь                                            | Ответ                          |
| ----- | ----------------------------------------------- | ------------------------------ |
| POST  | `/api/warehouses/:warehouseId/simulation/start` | 200, `StartSimulationResponse` |
| POST  | `/api/warehouses/:warehouseId/simulation/pause` | 200, `PauseSimulationResponse` |
| POST  | `/api/warehouses/:warehouseId/simulation/stop`  | 200, `StopSimulationResponse`  |

Тело запроса не требуется. `AuthGuard` проверяет access JWT, `@ActorUserId()` извлекает `sub` аутентифицированного пользователя. `@Param()` и `WarehousePathParamsDto` используют `warehousePathParamsSchema` из Shared и глобальный `ZodValidationPipe`. `actorUserId` не берётся из тела запроса; `warehouseId` берётся из URL. Проверка роли выполняется в каждом use case, а не только на HTTP-границе.

`packages/shared/src/contracts/simulation-runtime.ts` содержит строгие Zod-схемы публичных статусов и ответов, выведенные TypeScript-типы и `SIMULATION_HTTP_ERROR_CODES`. В ответах Start/Pause возвращаются только `warehouseId`, `runId`, `status`; в Stop — `warehouseId`, `status`. Внутренние owner/execution, состояние движка и Redis-данные не являются полями ответа. DTO ответов используются для Swagger; отдельная runtime-валидация исходящих ответов этими DTO не включена.

### Обработка ошибок

```text
SimulationApplicationError → ApplicationError → Error
ApiExceptionFilter → mapThrownError() → ApiError
```

Все семь ошибок Runtime наследуются от `SimulationApplicationError`, использующего общий `ApplicationError`. Маппинг задаётся `clientStatus` и при необходимости безопасным `clientMessage`. Глобальный фильтр и mapper не требуют отдельных правил для SimulationRuntime. Внутренние ошибки без `clientStatus` становятся generic 500; в лог попадают предусмотренные безопасные `logFields`, а не произвольное содержимое ошибки.

| HTTP | Публичный `code`                   | Причина                                                                                          |
| ---- | ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| 400  | `VALIDATION_ERROR`                 | Некорректный UUID в URL                                                                          |
| 401  | `UNAUTHORIZED`                     | Нет действительного access JWT                                                                   |
| 403  | `FORBIDDEN`                        | Не владелец склада                                                                               |
| 404  | `WAREHOUSE_NOT_FOUND`              | Склад отсутствует или недоступен пользователю                                                    |
| 404  | `MAP_NOT_FOUND`                    | Не найдена карта при новом Start                                                                 |
| 409  | `SIMULATION_BUSY`                  | Исчерпано ожидание блокировки                                                                    |
| 409  | `SIMULATION_INVALID_TRANSITION`    | Недопустимый переход статуса                                                                     |
| 409  | `SIMULATION_STATE_CONFLICT`        | CAS conflict или lock lost при команде                                                           |
| 422  | `SIMULATION_INITIALIZATION_FAILED` | `createSimulation()` вернул ожидаемый отказ инициализации                                        |
| 500  | `INTERNAL_ERROR`                   | Ошибка запуска Runner, повреждённое состояние симуляции или карты, неожиданная внутренняя ошибка |
| 503  | `SERVICE_UNAVAILABLE`              | Недоступность хранилища симуляции                                                                |

Общий формат: `{ code, message, details? }`. `details` предназначен для ошибок валидации. Причина CAS-конфликта, содержимое повреждённого JSON, исходные сообщения Redis и stack trace не выдаются клиенту. `SimulationInitializationError` на данном этапе не различает отказ из-за карты и отказ из-за другой конфигурации движка; неожиданное исключение не преобразуется в 422.

## Конфигурация

Переменные окружения валидируются существующим `apps/api/src/config/env.ts`. `.env.example` содержит стандартные значения локального окружения.

| Переменная                        | Значение локального окружения / default            | Назначение                               |
| --------------------------------- | -------------------------------------------------- | ---------------------------------------- |
| `SIMULATION_REDIS_URL`            | `redis://localhost:6379` в шаблоне; optional в API | Подключение Runtime к Redis              |
| `SIMULATION_KEY_PREFIX`           | `simulation-runtime:`                              | Изоляция ключей и канала                 |
| `SIMULATION_LOCK_TTL_MS`          | `10000`                                            | TTL блокировки                           |
| `SIMULATION_TICK_INTERVAL_MS`     | `1000`                                             | Целевой интервал тика                    |
| `SIMULATION_CARGO_HANDLING_TICKS` | `2`                                                | Погрузка и разгрузка в тиках             |
| `SIMULATION_MAX_SEARCH_TICKS`     | `100`                                              | Горизонт поиска маршрута                 |
| `SIMULATION_TEST_REDIS_URL`       | `redis://localhost:6379` в шаблоне                 | Redis для тестов, передаётся при запуске |
| `TEST_DATABASE_URL`               | Локальная `robots_test` в шаблоне                  | PostgreSQL для интеграционных тестов     |

Числовые параметры Runtime — положительные безопасные целые; интервал тика дополнительно ограничен максимальной задержкой Node.js (`2147483647` мс). Параметры движка сохраняются внутри `state.config` при новом Start и не заменяются при Resume. Изменение `.env` требует перезапуска API.

Runtime использует собственную настройку Redis независимо от `CACHE_DRIVER` и `REDIS_URL` Warehouse cache. Memory fallback для состояния симуляции отсутствует. Без `SIMULATION_REDIS_URL` приложение может запускаться, но Store симуляции недоступен, а Subscriber не подписывается.

## Graceful Shutdown

`app.enableShutdownHooks()` подключён в `main.ts`. При уничтожении Nest-модуля Runner помечается завершённым и отменяет локальные таймеры; Subscriber отменяет повторные подписки, инвалидирует сессию, удаляет обработчики и закрывает свой клиент. Основное Redis-подключение закрывается предусмотренным lifecycle cleanup.

Отдельного ожидания завершения всех уже запущенных операций (in-flight drain) нет. Уже отправленный CAS может завершиться во время shutdown. Отдельный сквозной тест завершения по системному сигналу не проводился. Сохранённая `running` запись не означает автоматического восстановления на следующем старте API.

**Решение ревизии:** Graceful Shutdown закрыт для MVP по результатам проверки кода. In-flight drain — потенциальное улучшение, а не обнаруженный дефект текущей реализации.

## Тестирование

| Уровень                      | Что проверяется                                                                                | Инфраструктура                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Shared contracts             | Статусы, UUID, обязательные поля, отсутствие внутренних полей                                  | Нет                                               |
| Unit / application           | Схемы запуска, mapper, переходы, права, lock и ошибки                                          | Тестовые зависимости                              |
| Runner                       | Таймеры, identity, retry, порядок операций, ошибки и отмена                                    | Управляемое время, тестовый Store                 |
| Redis Store                  | Lua, CAS, блокировки, сериализация и corruption                                                | Настоящий Redis при заданном test URL             |
| Pub/Sub unit                 | Parser, publisher, subscriber, retry и гонки сессий                                            | Тестовые клиенты                                  |
| HTTP mapping и HTTP boundary | JWT guard с mock AuthService, Zod, фильтр, параметры, ответы, ошибки                           | Nest/Supertest, mock use cases                    |
| Redis integration            | Несколько экземпляров компонентов, удалённая остановка, reconnect, пропуск события, изоляция   | Настоящий Redis, без PostgreSQL                   |
| HTTP integration             | Полный жизненный цикл через HTTP, параллельные Start, идемпотентность, роли и актуальная карта | Настоящие JWT, PostgreSQL, Redis, Runner и движок |

`simulation-execution-events.redis.integration.spec.ts` моделирует два набора Runtime-компонентов в одном процессе, а не два независимых процесса NestJS. HTTP-интеграция использует настоящие таймеры с тестовым интервалом 200 мс и ожидает продвижение состояния. Тесты Redis применяют уникальные префиксы и очищают собственные ключи; FLUSHALL/FLUSHDB не используются. Тесты PostgreSQL работают с отдельной базой `_test` и существующей проверкой URL перед миграциями.

Команды запуска приведены в [README.md](./README.md#тестирование). Обычный `vitest run` включает `simulation-http.spec.ts`, но исключает `*.integration.spec.ts` и `*.transport.spec.ts`. Для Redis используется `vitest.redis.integration.config.mts`, для HTTP с PostgreSQL — `vitest.integration.config.mts`. Перед запуском настоящих интеграций необходимо передать `SIMULATION_TEST_REDIS_URL` и проверить отсутствие пропусков.

## Гарантии и ограничения MVP

### Гарантии при штатной работе

- Симуляция выполняется сервером независимо от клиента.
- Один текущий сохранённый запуск на склад; повторный Start не создаёт дублирующий Runner.
- Устаревшие операции не могут перезаписать более новое состояние при соблюдении протокола token/identity CAS.
- Pause сохраняет состояние, Resume продолжает его без повторной инициализации, Stop удаляет запись.
- Только владелец может управлять симуляцией.
- Операции разных складов используют независимые ключи и локальные циклы.

### Известные ограничения

| Область                                | Состояние                                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| TTL / физическое перекрытие вычислений | Открытый вопрос; CAS защищает запись, но не абсолютную взаимную исключительность вычислений при истечении lease              |
| Pub/Sub                                | Доставка best effort; повторная подписка реализована, потерянное событие компенсируется проверкой Redis перед тиком          |
| Авария процесса / сбой старта Runner   | Возможен `running` без Runner; ручной Stop → Start, автоматического failover нет                                             |
| Повреждённое состояние                 | Обычный Stop не может прочитать и удалить повреждённый JSON; требуется административное восстановление                       |
| Graceful Shutdown                      | Закрыт для MVP по коду; in-flight drain оставлен на будущее                                                                  |
| Изменение Warehouse                    | Политика редактирования/удаления и смены membership во время симуляции не согласована; общей транзакции PostgreSQL/Redis нет |
| Сохранность                            | Runtime не ведёт историю, не восстанавливает state из PostgreSQL и не мигрирует несовместимые JSON-схемы                     |
| Frontend                               | Нет отдельного HTTP GET состояния, команд движка через Runtime API или потока событий тиков в рамках SWARMHOUSE-67           |
| Реальное время                         | Нет жёсткого дедлайна тика или гарантированного приоритета пользовательской команды перед следующим тиком                    |

Не следует трактовать Redis CAS как гарантию exactly-once вычислений, Pub/Sub как надёжную очередь событий, а `running` как подтверждение здоровья Runner. Гарантии сохранности при отказах самой инфраструктуры Redis зависят от её конфигурации и не являются отдельной реализованной гарантией Runtime.

## Будущие улучшения

Перечисленные направления не являются реализованными функциями текущего MVP:

- измерение worst-case длительности тика и обсуждение TTL, renewal, worker или кооперативного прерывания;
- heartbeat, takeover/failover и восстановление `running` после аварии;
- административная диагностика и восстановление повреждённых записей;
- ожидание завершения in-flight операций при shutdown;
- согласование политики изменения склада и членства во время активной симуляции;
- отдельный контракт чтения состояния, серверные команды движка и доставка обновлений frontend;
- история и долговременное восстановление состояния при необходимости;
- расширение CI для интеграций с Redis и PostgreSQL, многопроцессные тесты и профилирование.
