# @robots/simulation

**SWARMHOUSE · Версия 0.1.0 · MVP**

Независимый движок симуляции автоматизированного склада на TypeScript. Управляет мобильными роботами, распределяет задания на транспортировку грузов, планирует маршруты и выполняет дискретные шаги симуляции.

- [Подключение](#подключение)
- [Публичный API](#публичный-api)
- [Сериализация и восстановление состояния](#сериализация-и-восстановление-состояния)
- [Пример запуска](#пример-запуска)

Внутреннее устройство описано в [ARCHITECTURE.md](./ARCHITECTURE.md).

## Подключение

Пакет расположен в `packages/simulation` внутри pnpm monorepo SWARMHOUSE. Не зависит от NestJS, Next.js, базы данных, сети или системного времени. Runtime-зависимости — Zod и `@robots/shared`.

Контракты сериализуемого состояния определяются Zod-схемами, TypeScript-типы выводятся через `z.infer`. Для `Position` переиспользуется `warehouseMapCellSchema`, для `TaskStatus` — `taskStatusSchema` из Shared. Специализированные контракты состояния остаются внутри Simulation.

Из корня репозитория:

```bash
pnpm install
pnpm build:packages
pnpm --filter @robots/simulation test
pnpm --filter @robots/simulation test:typecheck
```

`build:packages` сначала собирает `@robots/shared`, затем `@robots/simulation`. Это обеспечивает наличие общих схем и деклараций типов при сборке и выполнении Simulation.

Для подключения к `@robots/api` в его `package.json` необходимо добавить workspace-зависимость, если она ещё не добавлена:

```json
{
  "dependencies": {
    "@robots/simulation": "workspace:*"
  }
}
```

После изменения зависимостей выполнить `pnpm install` из корня.

Импортировать только из корневого публичного API:

```ts
import { createSimulation, dispatch, step, simulationStateSchema } from '@robots/simulation';
import type { SimulationState, ApiCommand, DispatchResult, StepResult } from '@robots/simulation';
```

Пакет является приватным workspace-пакетом.

## Публичный API

Версия движка доступна через `ROBOT_ENGINE_VERSION` (`0.1.0`).

| Функция                    | Назначение                                   | Изменяет tick   |
| -------------------------- | -------------------------------------------- | --------------- |
| `createSimulation(config)` | Создаёт начальное состояние                  | Устанавливает 0 |
| `dispatch(state, command)` | Применяет команду и сразу планирует действия | Нет             |
| `step(state)`              | Планирует действия и выполняет один тик      | +1 при успехе   |

### createSimulation

```ts
createSimulation(config: SimulationInitConfig): CreateSimulationResult
```

```ts
type SimulationInitConfig = {
  grid: GridConfig;
  robotConfigs: readonly RobotConfig[];
  config: SimulationConfig;
};
```

При успехе возвращает `{ success: true, state }`, при ошибке — `{ success: false, errors }`.

Входная карта задаётся через `GridConfig`, а станции — через `StationConfig`:

```ts
type StationConfig = {
  id: string;
  position: Position;
};

type GridConfig = {
  width: number;
  height: number;
  obstacles: readonly Position[];
  stations: readonly StationConfig[];
};
```

Типы `GridConfig`, `StationConfig`, `Grid` и `Station` доступны через корневой публичный API. Контракты карты определяются Zod-схемами; здесь показана их структура.

Движок сам подготавливает внутреннюю карту `Grid`:

- добавляет физические позиции всех станций к статическим препятствиям;
- вычисляет `serviceCells` для каждой станции: свободные от статических препятствий ортогональные соседи внутри карты (в порядке UP, RIGHT, DOWN, LEFT);
- сохраняет координаты самой станции в `Station.position`;
- не исключает клетки обслуживания из-за текущей занятости роботами.

Передавать готовые `serviceCells` или заранее добавлять станции в `GridConfig.obstacles` не нужно. Пересечение станции с входным препятствием запрещено.

Проверяются настройки симуляции, размеры карты, координаты и идентификаторы станций, препятствия, наличие хотя бы одной клетки обслуживания у каждой станции, идентификаторы роботов, начальные и домашние позиции и направления, предусмотренные проверки дубликатов. Начальная и домашняя позиции робота не могут совпадать с физической клеткой станции. Полностью окружённая станция приводит к ошибке `INVALID_SERVICE_CELL`. Некорректная позиция станции, совпадение позиций станций и пересечение с препятствием приводят соответственно к `INVALID_STATION_POSITION`, `DUPLICATE_STATION_POSITION` и `STATION_OBSTACLE_COLLISION`.

Подготовка карты выполняется один раз при инициализации; `dispatch()` и `step()` используют уже сформированный `state.grid`.

Начальное состояние:

- `tick = 0`;
- все роботы имеют статус `idle`;
- маршруты и задания пусты.

### dispatch

```ts
dispatch(state: SimulationState, command: ApiCommand): DispatchResult
```

```ts
type ApiCommand =
  | {
      type: 'CREATE_TASK';
      task: {
        id: string;
        pickupStationId: string;
        deliveryStationId: string;
      };
    }
  | {
      type: 'FAULT_ROBOT';
      robotId: string;
    }
  | {
      type: 'RESTORE_ROBOT';
      robotId: string;
    };
```

`dispatch()` сначала применяет внешнюю команду в Core, затем при успехе запускает Orchestrator. Назначение заданий, отмена небезопасных маршрутов и попытки перепланирования происходят до возврата результата, в том числе на паузе.

Поддерживаемые команды:

- `CREATE_TASK` — создаёт задание со статусом `queued`. ID должен быть уникальным; станции должны существовать и различаться.
  - До назначения проверяется статическая достижимость доставки из клеток обслуживания станции погрузки. В качестве целей погрузки используются только клетки, из которых доступна хотя бы одна клетка разгрузки.
  - Если допустимых клеток погрузки нет, задание сразу переходит в `failed` с `failureReason: 'NO_PATH'`, независимо от наличия и состояния роботов.
  - Если допустимые клетки есть и найден маршрут доступного робота, задание сразу назначается и переходит в `in_progress`. Если робот уже находится на допустимой клетке погрузки, маршрут может не потребоваться.
  - Если все роботы проверены и для каждого получен `NO_PATH` до допустимых клеток погрузки, задание переходит в `failed / NO_PATH`.
  - При `BLOCKED`, `SEARCH_LIMIT`, отсутствии роботов или наличии непроверенных занятых, ожидающих либо неисправных роботов без найденного кандидата задание остаётся в `queued` и рассматривается повторно.
  - Событие `TASK_CREATED` предшествует `TASK_ASSIGNED` либо `TASK_FAILED`. Завершение неназначенного задания не меняет состояние робота и не требует `robotId` или `phase` у задания.
- `FAULT_ROBOT` — переводит робота в `fault` и отменяет его активный маршрут.
  - `TO_PICKUP` — задание возвращается в конец очереди.
  - `LOADING` — погрузка прерывается, её прогресс сбрасывается, задание возвращается в конец очереди.
  - `TO_DELIVERY` — задание и груз сохраняются за роботом.
  - `UNLOADING` — задание, груз и оставшееся время разгрузки сохраняются.
  - Возвращённое в очередь задание может быть назначено любому доступному роботу уже в том же `dispatch()`.
  - Неисправный робот остаётся физическим препятствием на карте. Небезопасные маршруты других роботов отменяются, предпринимается попытка перепланирования до возврата результата.
- `RESTORE_ROBOT` — восстанавливает неисправного робота.
  - Робот без активного задания переходит в `idle` и может сразу получить новое задание или маршрут парковки.
  - Робот в фазе `TO_DELIVERY` переходит в `waiting` для перепланирования маршрута. При успешном поиске в том же `dispatch()` он может вернуться в `busy`.
  - Робот в фазе `UNLOADING` переходит в `busy`; разгрузка продолжится со следующего тика.
  - Восстановление робота с недоставленным грузом по заданию со статусом `failed` запрещено (защитный сценарий). При корректном состоянии и неизменной геометрии карты предварительная проверка доставки предотвращает статическую недостижимость после погрузки. Обычная обратимая поломка с активным заданием не требует извлечения груза.

```ts
type DispatchResult =
  | {
      success: true;
      state: SimulationState;
      events: readonly SimulationEvent[];
    }
  | {
      success: false;
      source: 'CORE';
      error: CommandError;
    }
  | {
      success: false;
      source: 'ORCHESTRATOR';
      errors: readonly OrchestratorError[];
    };
```

При успехе сначала возвращаются события команды Core, затем события Orchestrator. При ошибке промежуточное состояние и события не возвращаются; вызывающая сторона сохраняет исходное состояние. Неуспешный поиск маршрута сам по себе не является внутренней ошибкой Orchestrator. Успешный `dispatch()` может вернуть задание со статусом `failed` и событие `TASK_FAILED`: это результат обработки задания, а не ошибка вызова API.

Время не продвигается. Команды можно выполнять между тиками, в том числе на паузе. Позиции и направления роботов не изменяются, таймеры погрузки и разгрузки не продвигаются. Движение начинается только при вызове `step()`.

```ts
const result = dispatch(state, {
  type: 'FAULT_ROBOT',
  robotId: 'robot-1',
});

if (result.success) {
  state = result.state;
} else if (result.source === 'CORE') {
  console.error(result.error);
} else {
  console.error(result.errors);
}
```

Внутренние команды назначения маршрутов, смены статусов и фаз не входят в публичный API.

### step

```ts
step(state: SimulationState): StepResult
```

`step()` запускает Orchestrator, затем выполняет `tick()` в Core. Безопасные существующие маршруты переиспользуются без повторного поиска. Небезопасные маршруты отменяются, отсутствующие маршруты планируются при необходимости. При перепланировании `TO_PICKUP` применяется та же фильтрация клеток погрузки по достижимости доставки, что и при назначении. Конкретный маршрут доставки строится после погрузки с учётом актуальной обстановки.

```ts
type StepResult =
  | {
      success: true;
      state: SimulationState;
      events: readonly SimulationEvent[];
    }
  | {
      success: false;
      source: 'ORCHESTRATOR';
      errors: readonly OrchestratorError[];
    }
  | {
      success: false;
      source: 'CORE';
      error: SimulationError;
    };
```

`OrchestratorError` является внутренним типом, доступным через структуру `DispatchResult` и `StepResult`, а не отдельным корневым экспортом.

При ошибке промежуточное состояние и события не возвращаются. Вызывающая сторона сохраняет исходное состояние. Ранее успешно выполненные внешние команды не отменяются.

### Состояние и события

`SimulationState` содержит:

| Поле           | Описание                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `tick`         | Текущий тик симуляции                                                                                  |
| `config`       | Конфигурация симуляции                                                                                 |
| `grid`         | Подготовленная карта: станции с позициями и `serviceCells`, препятствия с физическими клетками станций |
| `robotConfigs` | Конфигурации роботов                                                                                   |
| `robots`       | Текущие состояния роботов                                                                              |
| `routes`       | Активные маршруты                                                                                      |
| `tasks`        | Задания                                                                                                |

Параметры конфигурации:

| Параметр             | Описание                                  |
| -------------------- | ----------------------------------------- |
| `cargoHandlingTicks` | Длительность погрузки и разгрузки в тиках |
| `maxSearchTicks`     | Горизонт поиска маршрута                  |

Причины неуспешного поиска маршрута различаются: `NO_PATH` — статическая недостижимость, `BLOCKED` — блокировка движения (в том числе неподвижными роботами), `SEARCH_LIMIT` — достижение горизонта поиска без найденного маршрута после исключения известных блокировок. Для активного задания временная блокировка соответствует `waitingReason: 'BLOCKED'`, а исчерпание горизонта — `waitingReason: 'WAITING_FOR_PATH'`. Подробности описаны в [ARCHITECTURE.md](./ARCHITECTURE.md#результаты-поиска).

Движок не запускает собственный таймер. Вызывающая сторона хранит актуальный `state`, заменяет его только при успешном результате и не изменяет его вручную.

События доступны в `events`; их тип определяется полем `event.type` (`SimulationEvent`).

## Сериализация и восстановление состояния

Публичная Zod-схема `simulationStateSchema` позволяет проверить данные, прочитанные из внешнего хранилища. Тип `SimulationState` выводится из этой же схемы.

```ts
import { simulationStateSchema, step } from '@robots/simulation';
import type { SimulationState } from '@robots/simulation';

function serializeState(state: SimulationState): string {
  return JSON.stringify(state);
}

function restoreState(raw: string): SimulationState {
  const data: unknown = JSON.parse(raw);
  return simulationStateSchema.parse(data);
}

function continueSimulation(raw: string) {
  return step(restoreState(raw));
}
```

`parse()` возвращает типизированное состояние или выбрасывает ошибку валидации. Вместо него можно использовать `safeParse()` для получения результата проверки без исключения; некорректный JSON необходимо обрабатывать отдельно.

Схема проверяет структуру, типы, локальные ограничения полей и допустимые варианты состояния роботов и заданий. Она не заменяет бизнес-валидацию и не гарантирует согласованность всех данных (например, отсутствие коллизий или соответствие маршрутов карте).

Движок не выполняет дополнительную Zod-валидацию полного состояния внутри `createSimulation()`, `dispatch()` или `step()`. Бизнес-проверки инициализации выполняются отдельно, включая проверку физических позиций станций. Ответственность за проверку внешних данных, хранение и последовательное исполнение операций остаётся у вызывающей стороны. Восстановление предполагает корректное сохранённое состояние совместимого формата. Состояния старого формата, в которых у станций отсутствует `position`, не проходят текущую схему; автоматической миграции нет. При восстановлении `serviceCells` не пересчитываются: в хранилище находится уже подготовленный `Grid`, а не `GridConfig`.

## Пример запуска

Пример полного цикла: создание склада, добавление задания и выполнение тиков до завершения задания.

Координаты отсчитываются от нуля. Во входной карте указываются физические позиции станций; `createSimulation()` самостоятельно вычисляет клетки обслуживания и добавляет станции к статическим препятствиям.

```ts
import { createSimulation, dispatch, step } from '@robots/simulation';
import type { SimulationInitConfig } from '@robots/simulation';

const initConfig: SimulationInitConfig = {
  grid: {
    width: 10,
    height: 8,
    obstacles: [{ x: 4, y: 4 }],
    stations: [
      {
        id: 'pickup',
        position: { x: 2, y: 2 },
      },
      {
        id: 'delivery',
        position: { x: 7, y: 5 },
      },
    ],
  },
  robotConfigs: [
    {
      id: 'robot-1',
      name: 'Robot 1',
      initialPosition: { x: 0, y: 0 },
      initialDirection: 'RIGHT',
      homePosition: { x: 0, y: 0 },
      homeDirection: 'RIGHT',
    },
  ],
  config: {
    cargoHandlingTicks: 2,
    maxSearchTicks: 100,
  },
};

// Создание симуляции
const initialized = createSimulation(initConfig);

if (!initialized.success) {
  throw new Error(JSON.stringify(initialized.errors));
}

let state = initialized.state;

// Создание задания и немедленное планирование
const created = dispatch(state, {
  type: 'CREATE_TASK',
  task: {
    id: 'task-1',
    pickupStationId: 'pickup',
    deliveryStationId: 'delivery',
  },
});

if (!created.success) {
  throw new Error(JSON.stringify(created));
}

state = created.state;

// В данном примере задание уже назначено, маршрут построен,
// но tick всё ещё равен 0, а робот находится на исходной позиции.
console.log(created.events);
console.log(state.tick, state.tasks, state.routes);

// Выполнение симуляции.
// Ограничение цикла защищает пример от бесконечного ожидания.
for (let i = 0; i < 200; i++) {
  const result = step(state);

  if (!result.success) {
    throw new Error(JSON.stringify(result));
  }

  state = result.state;

  console.log(state.tick, result.events);

  const task = state.tasks.find((t) => t.id === 'task-1');

  if (task?.status === 'failed') {
    throw new Error(`Task failed: ${task.failureReason}`);
  }

  if (task?.status === 'completed') {
    break;
  }
}

// Проверка результата
const finalTask = state.tasks.find((t) => t.id === 'task-1');

if (finalTask?.status !== 'completed') {
  throw new Error('Task did not complete within 200 ticks');
}

console.log(finalTask);
```

После завершения задания можно продолжать вызывать `step()`, чтобы робот вернулся на парковку или получил новое задание.
