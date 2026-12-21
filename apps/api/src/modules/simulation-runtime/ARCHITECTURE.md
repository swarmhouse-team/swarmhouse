# SWARMHOUSE — Simulation Runtime Architecture

**Модули:** `SimulationRuntimeModule`, `SimulationStateModule`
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
- координацию операций между экземплярами API и синхронизацию запуска с удалением склада;
- обработку ошибок хранения и критических ошибок движка.

Runtime не реализует маршрутизацию, распределение заданий или правила движения роботов. Эти операции принадлежат [движку](../../../../../packages/simulation/README.md). PostgreSQL хранит данные Warehouse; Redis хранит текущее состояние запуска, а не историю тиков. Клиент не управляет временем симуляции и не обязан оставаться подключённым.

На данном этапе публичный HTTP API ограничен Start/Pause/Stop. Отдельное чтение состояния, команды `CREATE_TASK`, `FAULT_ROBOT`, `RESTORE_ROBOT` на серверной границе и трансляция состояния или событий движка на frontend в этот блок не входят. Наличие `dispatch()` в движке не означает, что эти операции уже подключены к Runtime API.

## Архитектурные принципы

- Один текущий запуск на `warehouseId`; разные склады имеют независимые циклы и блокировки.
- Redis — источник актуального состояния запуска. Runner не поддерживает отдельную постоянную копию `SimulationState`.
- Движок синхронный, не знает о NestJS, Redis, HTTP или реальном времени. Используются только его корневые публичные экспорты.
- Application определяет порты и правила жизненного цикла; Infrastructure реализует хранение, исполнение и уведомления. Presentation не содержит бизнес-логики.
- Изменения сохранённого запуска защищены распределённой Redis-блокировкой и проверкой token/identity при CAS (Compare-And-Set). Для подтверждённо повреждённой записи существует отдельный атомарный протокол сброса с проверкой token и исходного raw.
- Heartbeat конкретного execution — отдельный lease, не продление блокировки. Start и Delete дополнительно синхронизированы транзакционной блокировкой строки склада в PostgreSQL.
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

Warehouse предоставляет `WarehouseAccess`, `GetWarehouseMap` и порт `WarehouseLifecycleLock`. Runtime не обращается к Prisma-репозиториям Warehouse напрямую. Общий HTTP-фильтр не зависит от классов ошибок SimulationRuntime.

На уровне Nest-модулей зависимости организованы без цикла:

```mermaid
flowchart TD
    Runtime[SimulationRuntimeModule] --> Warehouse[WarehouseModule]
    Runtime --> State[SimulationStateModule]
    Warehouse --> State
    State --> Redis[(Redis)]
    Warehouse --> DB[(PostgreSQL)]
```

`SimulationStateModule` не импортирует WarehouseModule и предоставляет общие для Start/Pause/Stop/Delete Redis Store и LockService. События исполнения остаются в SimulationRuntimeModule; универсальный PubSubModule пока не реализован.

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
│       ├── resolve-simulation-run-heartbeat.ts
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
├── simulation-state.module.ts
├── simulation-runtime.module.ts
├── README.md
└── ARCHITECTURE.md
```

Тесты в схеме не показаны. Unit- и HTTP-тесты расположены рядом с соответствующими компонентами. Redis-интеграционный тест находится в корне модуля; HTTP-интеграция с PostgreSQL и Redis — в `apps/api/test/integration/simulation-runtime/`.

### Ответственность компонентов

| Компонент                                                | Ответственность                                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `StartSimulation` / `PauseSimulation` / `StopSimulation` | Авторизация, переходы статусов, согласование Store и Runner                        |
| `SimulationStateModule`                                  | Общий Redis connection, StateStore и LockService для Runtime и Warehouse           |
| `SimulationStateStore`                                   | Чтение, блокировки, CAS, проверка heartbeat и безопасный сброс повреждённой записи |
| `SimulationLockService`                                  | Ожидание Redis-блокировки для пользовательских команд и DeleteWarehouse            |
| `executeStoreOperation`                                  | Приведение ошибок чтения/записи к application errors                               |
| `resolveSimulationRunHeartbeat`                          | Проверка heartbeat и переход истёкшего исполнения в interrupted под lock           |
| `SimulationRunnerPort`                                   | Запуск, остановка и проверка наличия локального исполнения по полной identity      |
| `SimulationExecutionEventsPublisher`                     | Порт уведомления об остановленном исполнении                                       |
| `WarehouseLifecycleLock`                                 | Порт транзакционной блокировки существования склада для Start и Delete             |
| `PrismaWarehouseLifecycleLock`                           | PostgreSQL-адаптер: транзакция и SELECT FOR UPDATE                                 |
| `warehouse-map.mapper.ts`                                | Преобразование snapshot склада во входную конфигурацию движка                      |
| `simulation-run.ts`                                      | Схемы и типы сохранённого запуска                                                  |
| `RedisSimulationStateStore`                              | Сериализация, валидация, Lua CAS, heartbeat, блокировки и сброс corruption         |
| Redis Connection                                         | Получение и закрытие Redis-подключений                                             |
| Redis Publisher / Subscriber                             | Межпроцессное уведомление и восстановление подписки                                |
| `SimulationRunner`                                       | Серверные таймеры, тики, обработка ошибок движка                                   |
| `SimulationController`                                   | HTTP-граница и описание Swagger                                                    |

`SimulationRuntimeModule` — composition root для use cases, HTTP, Runner и событий исполнения. Он импортирует ConfigModule, WarehouseModule и SimulationStateModule; реэкспортирует SimulationStateModule. `SimulationRunnerPort` использует тот же singleton Runner. ID экземпляра API генерируется один раз на контекст приложения.

`SimulationStateModule` регистрирует и экспортирует `SimulationRedisConnection`, `SimulationStateStore` и `SimulationLockService`. WarehouseModule импортирует его и предоставляет `WarehouseLifecycleLock` через `PrismaWarehouseLifecycleLock`, используя существующий PrismaTransaction. Store и Publisher используют общее обычное Redis-подключение; Subscriber — отдельное. Общие порты IdGenerator (реализация UuidV7IdGenerator) и LoggerPort используются через DI.

## Модель состояния

Публичные статусы определяются `simulationStatusSchema` в Shared. Внутренний сохранённый запуск не включает статус idle.

| Статус        | Запись в Redis | Значение                                                                                     |
| ------------- | -------------- | -------------------------------------------------------------------------------------------- |
| `idle`        | Нет            | Текущего запуска нет                                                                         |
| `running`     | Да             | Запуск в статусе исполнения; здоровье конкретного execution определяется отдельно            |
| `paused`      | Да             | Время остановлено, состояние сохранено                                                       |
| `error`       | Да             | Критическая ошибка движка или запуска Runner; сохранён последний корректный state            |
| `interrupted` | Да             | Исполнение потеряло matching heartbeat; сохранён последний state, автоматического Resume нет |

`running` — сохранённый статус, а не доказательство здоровья процесса. Heartbeat принадлежит конкретному execution, а не всему API-инстансу. Потеря heartbeat обнаруживается лениво: Runner или команды Start/Pause сверяют его и при подтверждённом отсутствии совпадающего lease выполняют CAS running → interrupted. До такой проверки сырая запись может оставаться running.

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
      | { status: 'interrupted' }
    )
>;
```

### Идентификаторы

| Поле                  | Назначение                                                | Когда изменяется                    |
| --------------------- | --------------------------------------------------------- | ----------------------------------- |
| `warehouseId`         | Идентификатор склада                                      | Не меняется в рамках запуска        |
| `id` (`runId` в HTTP) | Идентификатор запуска                                     | Новый Start из idle                 |
| `executionId`         | Идентификатор периода активного исполнения                | Start из idle или Resume из paused  |
| `ownerInstanceId`     | Идентификатор экземпляра API, исполняющего текущий период | При назначении владельца исполнения |
| lock token            | Идентификатор конкретного захвата блокировки              | Каждый новый захват/попытка захвата |

`ownerInstanceId` не является идентификатором пользователя. Execution/owner существуют только у running; при переходе из running оба поля удаляются. Idle не сохраняется как JSON.

```text
idle
  → Start:  run A, execution 1, tick 0
  → Step:   run A, execution 1, tick 42
  → Pause:  run A, tick 42
  → Resume: run A, execution 2, tick 42
  → Stop:   no record (idle)
  → Start:  run B, execution 3, tick 0
```

При критической ошибке тика `error.tick` обозначает номер неудавшегося тика (`state.tick + 1`), а state остаётся последним корректным состоянием. Ошибка отдельного робота (fault), блокировка маршрута или невыполнимое задание не равнозначны ошибке всего запуска.

### Валидация состояния

`simulationRunSchema` — строгий discriminated union по status. Вложенное состояние проверяется публичной `simulationStateSchema` из `@robots/simulation`. Внутренние идентификаторы проверяются как непустые строки; публичные HTTP-идентификаторы — UUID. Общая UUID-схема (`uuidSchema` в Shared, `packages/shared/src/contracts/warehouse.ts`) нормализует их в lower-case, поэтому разные регистры одного UUID не создают разные Redis-ключи.

При чтении проверяются JSON, структура и совпадение warehouseId с ключом запроса. Нарушение приводит к `SimulationStateCorruptError`, а не к idle. Подтверждённо повреждённый run может сбросить только владелец через Stop по описанному ниже протоколу. Временная недоступность Redis не является доказательством corruption. Схема проверяет структуру и локальные ограничения, но не все инварианты движка. Миграция ранее сохранённых состояний несовместимого формата не реализована.

## Жизненный цикл

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> running: Start
    running --> paused: Pause
    paused --> running: Start (Resume)
    running --> error: Critical step failure
    running --> interrupted: Missing matching heartbeat
    running --> idle: Stop
    paused --> idle: Stop
    error --> idle: Stop
    interrupted --> idle: Stop
    running --> running: Start with active heartbeat
    paused --> paused: Pause (no-op)
    idle --> idle: Stop (no-op)
```

| Текущий статус | Start                                    | Pause                                 | Stop           |
| -------------- | ---------------------------------------- | ------------------------------------- | -------------- |
| `idle`         | Новый запуск                             | 409                                   | No-op          |
| `running`      | Существующий запуск при active heartbeat | Сохранить paused при active heartbeat | Удалить запись |
| `paused`       | Resume                                   | No-op                                 | Удалить запись |
| `error`        | 409                                      | 409                                   | Удалить запись |
| `interrupted`  | 409                                      | 409                                   | Удалить запись |

При обнаружении отсутствующего matching heartbeat Start/Pause фиксируют interrupted, если CAS подтверждён, и возвращают недопустимый переход (409). Из error/interrupted выход только через Stop → Start. При повреждённом состоянии Start/Pause возвращают ошибку; Stop может безопасно сбросить подтверждённо повреждённый run. Все команды сначала проверяют владельца, даже если операция идемпотентна.

### Start из idle и Resume

1. Проверить владельца, захватить Redis lock.
2. Открыть транзакцию PostgreSQL и заблокировать строку склада через WarehouseLifecycleLock; повторно проверить владельца.
3. Прочитать состояние под обеими блокировками и проверить heartbeat, если run имеет статус running.
4. Для idle получить актуальный snapshot через GetWarehouseMap, преобразовать конфигурацию и вызвать createSimulation(). При ожидаемом отказе инициализации не создавать run.
5. Сформировать running с новым runId/executionId и текущим ownerInstanceId. Для paused сохранить прежний runId, полный state и state.config, создать только новую execution identity.
6. CAS проверяет ожидаемую запись и token, сохраняет running вместе с начальным heartbeat.
7. Только после подтверждённого applied вызвать локальный Runner.start() под блокировками.
8. Завершить транзакцию PostgreSQL и освободить Redis lock.

Повторный Start из running с matching active heartbeat сохраняет identity и состояние. Если execution принадлежит текущему API, но локальный Runner отсутствует, ensureRunner проверяет его через isRunning и проверочный CAS run → run, затем запускает ровно это execution. Чужое активное execution не захватывается. Проверочный CAS не продлевает heartbeat без нового подтверждённого тика.

```mermaid
sequenceDiagram
    participant C as Controller
    participant U as StartSimulation
    participant W as Warehouse
    participant S as Redis Store
    participant D as PostgreSQL
    participant E as Simulation Engine
    participant R as Runner
    C->>U: execute
    U->>W: requireOwner
    U->>S: acquire lock
    U->>D: transaction / SELECT FOR UPDATE
    U->>W: requireOwner again
    U->>S: get current run
    U->>W: get current map (idle)
    U->>E: createSimulation(config)
    E-->>U: initial state
    U->>S: CAS(null, running) + heartbeat
    S-->>U: applied
    U->>R: start(execution)
    U->>D: commit
    U->>S: release lock
    U-->>C: warehouseId, runId, running
```

### Неопределённая запись и ошибка запуска Runner

Если ответ CAS потерян или Store сообщает об ошибке с неизвестным результатом записи, Start освобождает исходную блокировку и захватывает новую. recoverStart повторно читает Redis, подтверждает ровно attempted warehouseId/runId/executionId/ownerInstanceId и status running, проверяет heartbeat, затем при необходимости запускает локальный Runner через тот же проверочный CAS. Восстановление не создаёт новый run из idle и не переигрывает исходный CAS вслепую. Если попытка не подтверждена или заменена другим исполнением, команда не запускает Runner и сообщает об ошибке. recoverStart не захватывает SQL-блокировку повторно: он не создаёт run при его отсутствии, а только подтверждает сохранённую identity под Redis lock.

Если Runner.start() выбрасывает ошибку после подтверждённой записи, выполняется попытка остановить локальное исполнение по полной identity и компенсировать запись через CAS. При известном предыдущем idle/paused состоянии оно восстанавливается. Если предыдущий state уже нельзя безопасно восстановить (например, при восстановлении с продвинувшимся tick), сохраняется error с RUNNER_START_FAILED и последним корректным state. Ошибка либо конфликт компенсации логируются; исходная ошибка запуска остаётся ошибкой команды. Нельзя считать компенсацию успешной, если её результат не подтверждён.

### Pause и Stop

Pause из running с active heartbeat сохраняет последний прочитанный state, статус paused и удаляет execution/owner и heartbeat. Stop из любого корректного сохранённого состояния удаляет run и heartbeat через CAS.

Для подтверждённых Pause/Stop из running предпринимается локальный Runner.stop() по полной identity под блокировкой. После попытки освобождения Redis lock публикуется SIMULATION_EXECUTION_STOPPED. Ошибка остановки или публикации не отменяет подтверждённый переход. Публикация ожидается вне критической секции и может добавить задержку HTTP-ответу.

При чтении с SimulationStateCorruptError Stop может вызвать resetCorruptState под lock. Store повторно считывает raw, подтверждает corruption и атомарно удаляет только run и heartbeat при совпадающем token и неизменном raw. Отсутствие/валидная запись или изменение raw дают conflict; потеря token — lock-lost. Неопределённый результат сброса не считается успешным. Обычная Redis-ошибка не приводит к сбросу. У неизвестной identity не вызывается Runner.stop() и не публикуется событие остановки; старый Runner сверяет Store перед следующим тиком и не может восстановить удалённую запись.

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

Mapper не вычисляет `serviceCells` и не добавляет физические клетки станций к препятствиям. Это выполняет `createSimulation()` внутри движка. Новый запуск начинается с `tick = 0`, актуальной карты и начального состояния роботов. Во время запуска геометрия симуляции остаётся фиксированной; Resume не подменяет её текущей картой из PostgreSQL. Политика редактирования карты и смены membership при активном запуске отдельно не согласована; для удаления склада действует следующий guard.

### Удаление склада и связь блокировок

`DeleteWarehouse` разрешает удаление только в idle (run отсутствует). Любая корректная сохранённая запись running/paused/error/interrupted приводит к HTTP 409, WAREHOUSE_SIMULATION_ACTIVE. При corruption или недоступности Store удаление также запрещено: наличие idle нельзя подтвердить. Владелец должен сначала успешно выполнить Stop, в том числе безопасный сброс подтверждённой corruption.

Start и Delete используют один порядок получения блокировок:

1. Первичная проверка владельца до Redis.
2. Общий Redis lock склада.
3. Транзакция PostgreSQL и SELECT id FROM warehouses WHERE id = warehouseId FOR UPDATE через WarehouseLifecycleLock.
4. Повторная проверка владельца и чтение актуальных данных.
5. Для Delete: подтвердить idle, удалить карту и склад в одной транзакции. Инвалидация кеша, realtime-уведомление и лог выполняются после коммита.
6. Для Start: выполнить существующий протокол чтения, CAS и запуска Runner.
7. Завершить транзакцию и освободить Redis lock. При вложенной операции PostgreSQL-блокировка сохраняется до завершения внешней транзакции.

PrismaWarehouseLifecycleLock использует существующий PrismaTransaction, а не отдельное подключение. Блокируется одна строка склада, не вся таблица, и не на всё время жизни симуляции. Pause, Stop и Runner продолжают использовать Redis lock: они не создают новый run из idle.

Если Start первый записал running, Delete при отсутствии последующего Stop увидит незавершённый запуск и вернёт 409. Если Delete первым удалил idle склад, Start после ожидания SQL-блокировки получит 404. При истечении Redis TTL во время Delete следующий Start может получить Redis lock, но должен дождаться завершения транзакции PostgreSQL. Устаревший Redis release не удаляет чужой token. Эта гонка проверена реальным HTTP-тестом с контролируемым истечением Redis lock и ожиданием конкретной PostgreSQL-транзакции.

Это не распределённая транзакция Redis/PostgreSQL: откат SQL сам по себе не откатывает уже выполненный Redis CAS; при неизвестном результате записи применяются описанные выше правила восстановления. SQL-блокировка защищает существование склада между Start и Delete. Она не доказывает абсолютную взаимную исключительность синхронных вычислений Runner при истечении lease.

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

`start(execution)` регистрирует исполнение, принадлежащее текущему экземпляру API. Повторный запуск с той же полной identity — no-op. Новый период исполнения заменяет прежнюю локальную запись этого склада. `stop(execution)` отменяет только совпадающее исполнение. Старый callback не должен отменять новый запуск или планировать ему таймеры. isRunning(execution) проверяет соответствие полной локальной identity.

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
    E -- Yes --> HB{Matching active heartbeat?}
    HB -- No --> IT[Resolve interrupted with guarded CAS]
    IT --> J[Release lock in finally]
    HB -- Yes --> G[Engine step]
    G --> H[Build next running or error run]
    H --> I[CAS expected identity, token and heartbeat]
    I --> J
    J --> K[Schedule next tick, retry or stop]
```

Схема показывает основной поток; занятая блокировка, недоступность Redis и отмена обрабатываются отдельно. Актуальность локального исполнения повторно проверяется после асинхронных границ и перед сохранением результата. Следующий таймер планируется только после завершения текущего цикла и попытки освобождения блокировки.

При успешном step() сохраняется новое состояние; heartbeat атомарно продлевается только при подтверждённой записи увеличившегося tick. Если heartbeat истёк между вычислением и CAS, устаревший результат не принимается. Старый execution не может воскресить heartbeat; следующая проверка состояния может зафиксировать interrupted. При критической ошибке движка формируется error с исходным состоянием и удаляется heartbeat при подтверждённом переходе. События step() не публикуются на frontend и не сохраняются в журнале.

### Реакция на ошибки

| Ситуация                                              | Реакция Runner                                                                                |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Lock busy                                             | Новая попытка через 100 мс                                                                    |
| CAS lock-lost                                         | Новая попытка с новым захватом и чтением; старый результат не переносится                     |
| CAS conflict                                          | Устаревшая запись отклоняется; выполнение сверяется с актуальным состоянием либо прекращается |
| Нет записи, не running или другая identity            | Остановка без дальнейших тиков                                                                |
| Нет matching heartbeat                                | Попытка зафиксировать interrupted; нормальный тик не выполняется                              |
| Временная ошибка Redis (acquire/read/write/heartbeat) | Повтор через 1000 мс с новым чтением                                                          |
| SimulationStateCorruptError                           | Логирование и остановка локального исполнения                                                 |
| Неуспешный step() (CORE)                              | Попытка сохранить error с кодом движка                                                        |
| Неуспешный step() (ORCHESTRATOR)                      | Попытка сохранить error с ORCHESTRATOR_ERROR                                                  |
| Исключение из step()                                  | Попытка сохранить error с ENGINE_EXCEPTION                                                    |
| Подтверждённая запись error или interrupted           | Остановка локального исполнения                                                               |
| Ошибка освобождения lock                              | Логирование; подтверждённый результат не откатывается                                         |
| Неожиданная ошибка вне обычного протокола тика        | Логирование и остановка локального цикла                                                      |

Повтор после ошибки Store не означает повторную запись старого результата. Состояние сначала перечитывается. При недоступном Redis нельзя гарантировать сохранение статуса error или interrupted.

## Redis Store и конкурентный доступ

### Структура ключей

При стандартном `SIMULATION_KEY_PREFIX=simulation-runtime:`:

| Ключ                                                   | Содержимое                                           |
| ------------------------------------------------------ | ---------------------------------------------------- |
| `simulation-runtime:warehouse:<warehouseId>:run`       | Один JSON SimulationRun без TTL                      |
| `simulation-runtime:warehouse:<warehouseId>:lock`      | Уникальный token с TTL                               |
| `simulation-runtime:warehouse:<warehouseId>:heartbeat` | Lease с identity конкретного running execution и TTL |
| `simulation-runtime:execution-events`                  | Pub/Sub канал (не запись состояния)                  |

Префикс позволяет изолировать окружения. Pause не ограничен временем жизни lock. Stop удаляет run и heartbeat, поэтому следующий Start создаёт симуляцию заново. История тиков и долговременное восстановление состояния в PostgreSQL отсутствуют.

### Порт хранилища

```ts
abstract class SimulationStateStore {
  abstract get(warehouseId: string): Promise<SimulationRun | null>;

  abstract hasActiveHeartbeat(
    warehouseId: string,
    execution: Extract<SimulationRunIdentity, { status: 'running' }>,
  ): Promise<boolean>;

  abstract tryAcquire(warehouseId: string, token: string): Promise<boolean>;
  abstract release(warehouseId: string, token: string): Promise<boolean>;

  abstract compareAndSet(
    warehouseId: string,
    lockToken: string,
    expected: SimulationRunIdentity | null,
    next: SimulationRun | null,
  ): Promise<SimulationStateWriteResult>;

  abstract resetCorruptState(
    warehouseId: string,
    lockToken: string,
  ): Promise<SimulationStateWriteResult>;
}
```

SimulationStateWriteResult: applied | conflict | lock-lost. get допускает чтение для наблюдения и тестов; изменения обязаны использовать протокол блокировки и защищённые операции Store. Безусловные SET/DEL записи запуска вне протокола не допускаются.

### Блокировка

Захват: SET lockKey token PX lockTtlMs NX. Освобождение — Lua-скрипт, удаляющий ключ только при совпадении token. Старый release не должен удалить чужую новую блокировку.

SimulationLockService используется пользовательскими командами и DeleteWarehouse: при занятой блокировке повторяет захват со свежим token каждые 100 мс, с бюджетом ожидания 10 секунд. Поздний успешный захват после бюджета освобождается без выполнения команды. Это не жёсткий HTTP timeout. Runner использует собственную политику повторных попыток, не удерживает блокировку между тиками.

### Compare-And-Set

Lua CAS атомарно проверяет token, ожидаемую identity записи и необходимые heartbeat-условия:

- expected = null: запись должна отсутствовать;
- для существующей записи: должны совпадать id и status;
- для running дополнительно проверяются executionId и ownerInstanceId;
- операции с running проверяют heartbeat по правилам конкретного перехода: нормальный тик/пауза/ошибка требуют matching lease, переход в interrupted разрешён при отсутствии matching lease, Stop может удалить также истёкший run.

При совпадении выполняется SET нового JSON или DEL при next = null вместе с соответствующим обновлением/удалением heartbeat. Возвращается applied, conflict или lock-lost. Ошибка Redis не подменяется одним из этих результатов.

Tick и версия записи не входят в expected identity. Нельзя переносить вычисленный старый результат на новую блокировку или автоматически переигрывать неподтверждённую запись. Проверочный CAS и компенсация Start — отдельные, явно проверяемые операции; это не blind retry.

### Heartbeat исполнения

Начальный heartbeat создаётся атомарно при Start/Resume вместе с running. Он привязан к полной identity и имеет собственный TTL SIMULATION_HEARTBEAT_TTL_MS. Продление происходит только при подтверждённом увеличении tick. Повторный Start, проверочный CAS run → run и чтение не продлевают lease.

Отсутствующий, некорректный или несовпадающий heartbeat не подтверждает здоровье execution. Ошибка чтения Redis не считается отсутствием heartbeat. Старое execution с истёкшим lease не может продлить heartbeat или сохранить устаревший тик. При переходе из running в paused/error/interrupted или удалении run heartbeat удаляется.

### Сброс повреждённой записи

resetCorruptState сначала читает raw и проверяет его той же схемой и warehouseId, что get. Только подтверждённый SimulationStateCorruptError разрешает продолжить. Lua проверяет актуальный lock token и точное совпадение raw; если запись исчезла, стала валидной или заменена, сброс не применяется. При успехе атомарно удаляются run и heartbeat. Сам lock освобождается общим LockService. Временная ошибка Redis, например ошибка сети или WRONGTYPE, сама по себе не разрешает удаление.

### TTL — компромисс MVP

SIMULATION_LOCK_TTL_MS=10000 защищает от вечной блокировки после падения процесса. При истечении lease устаревшие CAS и release отклоняются проверками token/identity.

Если синхронный step() выполняется дольше TTL, другой экземпляр API может захватить lock, пока прежний процесс ещё вычисляет старый тик. CAS и heartbeat не позволят принять устаревший результат, но не гарантируют физического отсутствия перекрывающихся вычислений. Heartbeat execution не является renewal самого Redis lock: автоматическое продление Redis lock и fencing внешних эффектов не реализованы. Для конкретной гонки Start/Delete используется дополнительно транзакционная блокировка PostgreSQL.

### Pause/Stop во время тика

При действующем lock команда ждёт освобождения критической секции и читает последнее сохранённое состояние. Синхронный step() не прерывается. После подтверждённого перехода прежнее execution не должно сохранять новый тик. При истечении TTL возможен расчёт старого тика, но его устаревшая запись отклоняется. Строгого приоритета ожидающей HTTP-команды перед следующим тиком и гарантии мгновенной остановки нет.

## Несколько экземпляров API и Pub/Sub

Каждый экземпляр API имеет собственный Runner и уникальный `ownerInstanceId`. Для конкретного склада право активного исполнения определяется сохранённой identity running и совпадающим active heartbeat. Start из `paused` может быть обработан другим экземпляром, который становится новым владельцем исполнения.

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

Это внутреннее инфраструктурное уведомление симуляции, не событие движка и не WebSocket-событие клиента. Publisher отправляет его только после подтверждённого перехода из `running` и попытки освобождения lock. Subscriber использует отдельное Redis-подключение, проверяет канал, строгую Zod-схему и `ownerInstanceId`, игнорирует неподходящие сообщения. Runner останавливает только соответствующую полную identity, поэтому запоздавшее событие старого исполнения не отменяет новый Resume.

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

Восстановление соединения и подписки не означает автоматическое восстановление исполнения после падения процесса. Пока matching heartbeat активен, повторный Start может восстановить отсутствующий локальный Runner только для собственного execution. При истечении heartbeat запись лениво переводится в interrupted; чтобы начать новый запуск, владелец выполняет Stop → Start. Автоматического takeover/failover и фонового обхода всех складов нет.

## HTTP API и ошибки

Контроллер расположен в `presentation/http/simulation.controller.ts`, зарегистрирован в `SimulationRuntimeModule`. NestJS глобально добавляет префикс `api`.

| Метод  | Путь                                            | Ответ                          |
| ------ | ----------------------------------------------- | ------------------------------ |
| POST   | `/api/warehouses/:warehouseId/simulation/start` | 200, `StartSimulationResponse` |
| POST   | `/api/warehouses/:warehouseId/simulation/pause` | 200, `PauseSimulationResponse` |
| POST   | `/api/warehouses/:warehouseId/simulation/stop`  | 200, `StopSimulationResponse`  |
| DELETE | `/api/warehouses/:warehouseId`                  | 204, если симуляция idle       |

Тело запроса не требуется. `AuthGuard` проверяет access JWT, `@ActorUserId()` извлекает `sub` аутентифицированного пользователя. `@Param()` и `WarehousePathParamsDto` используют `warehousePathParamsSchema` из Shared и глобальный `ZodValidationPipe`. `actorUserId` не берётся из тела запроса; `warehouseId` берётся из URL. Проверка роли выполняется в каждом use case, а не только на HTTP-границе.

`packages/shared/src/contracts/simulation-runtime.ts` содержит строгие Zod-схемы публичных статусов и ответов, выведенные TypeScript-типы и `SIMULATION_HTTP_ERROR_CODES`. В ответах Start/Pause возвращаются только `warehouseId`, `runId`, `status`; в Stop — `warehouseId`, `status`. Внутренние owner/execution, состояние движка и Redis-данные не являются полями ответа. DTO ответов используются для Swagger; отдельная runtime-валидация исходящих ответов этими DTO не включена. SimulationApiErrorDto и WarehouseApiErrorDto построены через createZodDto(apiErrorSchema). В ApiOperation каждой lifecycle-команды описаны допустимые и запрещённые переходы; 409 задокументирован отдельно для Start, Pause, Stop и Delete с конкретными публичными кодами. Stop не имеет SIMULATION_INVALID_TRANSITION. Генерация OpenAPI и ссылки на error DTO проверяются интеграционным тестом.

### Обработка ошибок

```text
SimulationApplicationError → ApplicationError → Error
ApiExceptionFilter → mapThrownError() → ApiError
```

Все семь ошибок Runtime наследуются от `SimulationApplicationError`, использующего общий `ApplicationError`. Маппинг задаётся `clientStatus` и при необходимости безопасным `clientMessage`. Глобальный фильтр и mapper не требуют отдельных правил для SimulationRuntime. Внутренние ошибки без `clientStatus` становятся generic 500; в лог попадают предусмотренные безопасные `logFields`, а не произвольное содержимое ошибки.

| HTTP | Публичный `code`                   | Причина                                                                                                                       |
| ---- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`                 | Некорректный UUID в URL                                                                                                       |
| 401  | `UNAUTHORIZED`                     | Нет действительного access JWT                                                                                                |
| 403  | `FORBIDDEN`                        | Не владелец склада                                                                                                            |
| 404  | `WAREHOUSE_NOT_FOUND`              | Склад отсутствует или недоступен пользователю                                                                                 |
| 404  | `MAP_NOT_FOUND`                    | Не найдена карта при новом Start                                                                                              |
| 409  | `SIMULATION_BUSY`                  | Исчерпано ожидание блокировки                                                                                                 |
| 409  | `SIMULATION_INVALID_TRANSITION`    | Недопустимый переход статуса                                                                                                  |
| 409  | `SIMULATION_STATE_CONFLICT`        | CAS conflict, потеря lock или конфликт при защищённом сбросе                                                                  |
| 409  | `WAREHOUSE_SIMULATION_ACTIVE`      | Delete запрещён, пока сохранённый run не сброшен через Stop                                                                   |
| 422  | `SIMULATION_INITIALIZATION_FAILED` | `createSimulation()` вернул ожидаемый отказ инициализации                                                                     |
| 500  | `INTERNAL_ERROR`                   | Ошибка запуска Runner, повреждённое состояние симуляции или карты, ошибка PostgreSQL или другая неожиданная внутренняя ошибка |
| 503  | `SERVICE_UNAVAILABLE`              | Недоступность хранилища симуляции                                                                                             |

Общий формат: `{ code, message, details? }`. `details` предназначен для ошибок валидации. Причина CAS-конфликта, содержимое повреждённого JSON, исходные сообщения Redis и stack trace не выдаются клиенту. `SimulationInitializationError` на данном этапе не различает отказ из-за карты и отказ из-за другой конфигурации движка; неожиданное исключение не преобразуется в 422.

## Конфигурация

Переменные окружения валидируются существующим `apps/api/src/config/env.ts`. `.env.example` содержит стандартные значения локального окружения.

| Переменная                        | Значение локального окружения / default            | Назначение                               |
| --------------------------------- | -------------------------------------------------- | ---------------------------------------- |
| `SIMULATION_REDIS_URL`            | `redis://localhost:6379` в шаблоне; optional в API | Подключение Runtime к Redis              |
| `SIMULATION_KEY_PREFIX`           | `simulation-runtime:`                              | Изоляция ключей и канала                 |
| `SIMULATION_LOCK_TTL_MS`          | `10000`                                            | TTL блокировки                           |
| `SIMULATION_HEARTBEAT_TTL_MS`     | `15000`                                            | TTL heartbeat конкретного execution      |
| `SIMULATION_TICK_INTERVAL_MS`     | `1000`                                             | Целевой интервал тика                    |
| `SIMULATION_CARGO_HANDLING_TICKS` | `2`                                                | Погрузка и разгрузка в тиках             |
| `SIMULATION_MAX_SEARCH_TICKS`     | `100`                                              | Горизонт поиска маршрута                 |
| `SIMULATION_TEST_REDIS_URL`       | `redis://localhost:6379` в шаблоне                 | Redis для тестов, передаётся при запуске |
| `TEST_DATABASE_URL`               | Локальная `robots_test` в шаблоне                  | PostgreSQL для интеграционных тестов     |

Числовые параметры Runtime — положительные безопасные целые; интервал тика дополнительно ограничен максимальной задержкой Node.js (`2147483647` мс). SIMULATION_HEARTBEAT_TTL_MS должен быть больше SIMULATION_TICK_INTERVAL_MS. Параметры движка сохраняются внутри `state.config` при новом Start и не заменяются при Resume. Изменение `.env` требует перезапуска API.

Runtime использует собственную настройку Redis независимо от `CACHE_DRIVER` и `REDIS_URL` Warehouse cache. Memory fallback для состояния симуляции отсутствует. Без SIMULATION_REDIS_URL приложение может запускаться, но Store симуляции недоступен, Subscriber не подписывается, а команды симуляции и DeleteWarehouse не могут подтвердить состояние и отклоняются с 503 после проверки прав.

## Graceful Shutdown

`app.enableShutdownHooks()` подключён в `main.ts`. При уничтожении Nest-модуля Runner помечается завершённым и отменяет локальные таймеры; Subscriber отменяет повторные подписки, инвалидирует сессию, удаляет обработчики и закрывает свой клиент. Основное Redis-подключение закрывается предусмотренным lifecycle cleanup.

Отдельного ожидания завершения всех уже запущенных операций (in-flight drain) нет. Уже отправленный CAS может завершиться во время shutdown. Отдельный сквозной тест завершения по системному сигналу не проводился. Сохранённая running запись не означает автоматического восстановления на следующем старте API. После потери heartbeat соответствующий execution может быть переведён в interrupted при следующей успешной проверке и CAS.

**Решение ревизии:** Graceful Shutdown закрыт для MVP по результатам проверки кода. In-flight drain — потенциальное улучшение, а не обнаруженный дефект текущей реализации.

## Тестирование

| Уровень                           | Что проверяется                                                                                                                          | Инфраструктура                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Shared contracts                  | Статусы, UUID, обязательные поля, отсутствие внутренних полей                                                                            | Нет                                               |
| Unit / application                | Схемы запуска, mapper, переходы, права, lock и ошибки                                                                                    | Тестовые зависимости                              |
| Runner                            | Таймеры, identity, retry, порядок операций, ошибки и отмена                                                                              | Управляемое время, тестовый Store                 |
| Redis Store                       | Lua, CAS, token/identity, heartbeat, истечение TTL, атомарный сброс corruption                                                           | Настоящий Redis при заданном test URL             |
| Pub/Sub unit                      | Parser, publisher, subscriber, retry и гонки сессий                                                                                      | Тестовые клиенты                                  |
| HTTP mapping и HTTP boundary      | JWT guard с mock AuthService, Zod, фильтр, параметры, ответы, ошибки                                                                     | Nest/Supertest, mock use cases                    |
| Redis integration                 | Несколько экземпляров компонентов, удалённая остановка, reconnect, пропуск события, изоляция                                             | Настоящий Redis, без PostgreSQL                   |
| HTTP integration                  | Полный жизненный цикл, UUID casing, heartbeat и рестарт, сброс corruption, concurrent Start/Delete, Redis TTL во время удаления, OpenAPI | Настоящие JWT, PostgreSQL, Redis, Runner и движок |
| Warehouse transaction integration | Удаление и откат транзакции, PostgreSQL row lock                                                                                         | Настоящий PostgreSQL, тестовые Redis-адаптеры     |

`simulation-execution-events.redis.integration.spec.ts` моделирует два набора Runtime-компонентов в одном процессе, а не два независимых процесса NestJS. HTTP-интеграция использует настоящие таймеры с тестовым интервалом 200 мс и ожидает продвижение состояния. Тесты Redis применяют уникальные префиксы и очищают собственные ключи; FLUSHALL/FLUSHDB не используются. Тесты PostgreSQL работают с отдельной базой `_test` и существующей проверкой URL перед миграциями.

Команды запуска приведены в [README.md](./README.md#тестирование). Обычный `vitest run` включает `simulation-http.spec.ts`, но исключает `*.integration.spec.ts` и `*.transport.spec.ts`. Для Redis используется `vitest.redis.integration.config.mts`, для HTTP с PostgreSQL — `vitest.integration.config.mts`. Перед запуском настоящих интеграций необходимо передать SIMULATION_TEST_REDIS_URL и проверить отсутствие пропусков. Redis-интеграции с отдельным конфигом запускаются отдельно от обычного vitest run. Concurrent Start/Delete проверяется с контролируемыми барьерами и реальным ожиданием PostgreSQL row lock после истечения Redis TTL.

## Гарантии и ограничения MVP

### Гарантии при штатной работе

- Симуляция выполняется сервером независимо от клиента.
- Один текущий сохранённый run на склад; повторный Start не создаёт дублирующий Runner.
- Устаревшие операции не могут перезаписать более новое состояние при соблюдении протокола token/identity/heartbeat CAS.
- Heartbeat создаётся вместе с running и продлевается только успешным тиком; истёкший execution не может восстановить свой lease.
- Pause сохраняет состояние, Resume продолжает его без повторной инициализации, Stop удаляет run и heartbeat.
- Stop владельца может сбросить подтверждённо повреждённую запись без угадывания identity; сбой Redis не считается corruption.
- Только владелец может управлять симуляцией и удалять склад.
- Удаление разрешено только в idle. Общий Redis lock и транзакционная блокировка строки защищают Start/Delete от создания run удалённого склада при соблюдении протокола, в том числе в проверенном сценарии истечения TTL во время удаления.
- Операции разных складов используют независимые ключи и локальные циклы.

### Известные ограничения

| Область                                | Состояние                                                                                                                                                                                |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TTL / физическое перекрытие вычислений | CAS и heartbeat защищают запись; не гарантируется абсолютное отсутствие перекрывающихся вычислений при истечении lease                                                                   |
| Pub/Sub                                | Доставка best effort; повторная подписка реализована, потерянное событие компенсируется проверкой Redis перед тиком                                                                      |
| Авария процесса / сбой старта Runner   | Heartbeat и lazy detection interrupted, проверяемое восстановление неопределённого CAS и компенсация Runner.start реализованы; фонового watchdog и автоматического takeover/failover нет |
| Повреждённое состояние                 | Подтверждённый corrupt run можно сбросить через Stop; это удаление состояния, а не восстановление из резервной копии. При недоступном Store удаление запрещено                           |
| Graceful Shutdown                      | Закрыт для MVP по коду; in-flight drain оставлен на будущее                                                                                                                              |
| Изменение Warehouse                    | Delete защищён; более широкая политика редактирования карты и изменения membership остаётся отдельным вопросом                                                                           |
| PostgreSQL/Redis                       | Две системы хранения без общей атомарной транзакции: SQL rollback не откатывает Redis CAS; блокировка строки защищает согласование Start/Delete                                          |
| Сохранность                            | Runtime не ведёт историю, не восстанавливает state из PostgreSQL и не мигрирует несовместимые JSON-схемы                                                                                 |
| Frontend                               | Нет отдельного HTTP GET состояния, команд движка через Runtime API или потока событий тиков в рамках SWARMHOUSE-67                                                                       |
| Реальное время                         | Нет жёсткого дедлайна тика или гарантированного приоритета пользовательской команды перед следующим тиком                                                                                |

Не следует трактовать Redis CAS как гарантию exactly-once вычислений, Pub/Sub как надёжную очередь событий, а raw running как подтверждение здоровья Runner. Гарантии сохранности при отказах самой инфраструктуры Redis зависят от её конфигурации и не являются отдельной реализованной гарантией Runtime.

## Будущие улучшения

Перечисленные направления не являются реализованными функциями текущего MVP:

- измерение worst-case длительности тика и обсуждение TTL, продления Redis lock, fencing внешних эффектов, worker или кооперативного прерывания;
- фоновый watchdog, takeover/failover и автоматическое восстановление исполнения после аварии;
- административная диагностика и восстановление данных из резервной копии (безопасный сброс через Stop уже реализован);
- общий PubSubModule с контрактами публикации, подписки и отписки для разных модулей и общей инфраструктурой Redis, когда появится второй реальный потребитель;
- ожидание завершения in-flight операций при shutdown;
- согласование политики редактирования карты и изменения membership во время активной симуляции;
- отдельный контракт чтения состояния, серверные команды движка и доставка обновлений frontend;
- история и долговременное восстановление состояния при необходимости;
- расширение CI для интеграций с Redis и PostgreSQL, многопроцессные тесты и профилирование.
