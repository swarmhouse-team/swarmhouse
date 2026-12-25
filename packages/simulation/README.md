# @robots/simulation

**SWARMHOUSE · Версия 0.1.0 · MVP**

Независимый движок симуляции автоматизированного склада на TypeScript. Управляет мобильными роботами, распределяет задания на транспортировку грузов, планирует маршруты и выполняет дискретные шаги симуляции.

- [Подключение](#подключение)
- [Публичный API](#публичный-api)
- [Пример запуска](#пример-запуска)

Внутреннее устройство описано в [ARCHITECTURE.md](./ARCHITECTURE.md).

## Подключение

Пакет расположен в `packages/simulation` внутри pnpm monorepo SWARMHOUSE. Не имеет runtime-зависимостей от NestJS, Next.js, базы данных, сети или системного времени. `Position` реэкспортируется из `@robots/shared` как псевдоним типа `WarehouseMapCell`. `TaskStatus` выводится из контракта задания симуляции.

Из корня репозитория:

```bash
pnpm install
pnpm build:packages
pnpm --filter @robots/simulation test
pnpm --filter @robots/simulation test:typecheck
```

`build:packages` сначала собирает `@robots/shared`, затем `@robots/simulation`. Это обеспечивает наличие деклараций общих типов при сборке Simulation.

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
import { createSimulation, dispatch, step } from '@robots/simulation';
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

Проверяются конфигурация, размеры карты, препятствия, станции, клетки обслуживания, идентификаторы роботов, начальные и домашние позиции и направления, дублирующиеся позиции и идентификаторы в предусмотренных проверках.

После валидации движок один раз делит карту на секторы. Соседние по стороне свободные клетки принадлежат одному сектору. Стены и другие статические препятствия разделяют сектора, а роботы и резервации на них не влияют. Наличие изолированных секторов допускается. Отдельных предупреждений при запуске нет.

Входная карта имеет тип `GridConfig`. В `state.grid` движок возвращает
подготовленную карту `Grid` с рассчитанным индексом `connectivity`.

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

- `CREATE_TASK` создаёт задание со статусом `queued`. ID должен быть уникальным. Станции должны существовать и различаться.
  - Если у станций нет общего сектора, задание сразу получает статус `failed` с причиной `NO_PATH`.
  - Если общие сектора есть, но ни в одном из них нет робота, причина отказа — `NO_ROBOT_IN_COMPONENT`. Это правило действует и на пустом складе.
  - Если подходящие роботы заняты, ожидают или неисправны, задание остаётся в очереди. То же происходит, если свободные кандидаты не нашли маршрут из-за блокировки или лимита поиска.
  - При успешном назначении задание переходит в `in_progress`. Роботу, который уже находится на подходящей клетке погрузки, маршрут может не потребоваться.
  - При немедленном назначении или отказе за `TASK_CREATED` следует `TASK_ASSIGNED` или `TASK_FAILED`. Причина отказа доступна в `failureReason` задания и события. У неназначенного задания отсутствуют `robotId` и `phase`.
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

`step()` запускает Orchestrator, затем выполняет `tick()` в Core. Безопасные существующие маршруты переиспользуются без повторного поиска. Небезопасные маршруты отменяются, отсутствующие маршруты планируются при необходимости. При перепланировании `TO_PICKUP` движок проверяет, доступна ли разгрузка из сектора назначенного робота. Перед поиском маршрута движок выбирает цели в секторе робота и исключает
клетки, занятые другими неподвижными роботами. Если все цели в секторе
заблокированы таким образом, поиск сразу возвращает `BLOCKED`.
Если другой робот освободит клетку по действующему маршруту,
планировщик может включить ожидание в маршрут. Конкретный маршрут доставки строится после погрузки с учётом актуальной обстановки.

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

### Проверка связности карты

Проверка связности доступна через публичный API без запуска симуляции.

| Функция                          | Назначение                                |
| -------------------------------- | ----------------------------------------- |
| `createGrid()`                   | Валидирует карту и рассчитывает связность |
| `getComponentId()`               | Возвращает сектор указанной клетки        |
| `areStationsConnected()`         | Проверяет наличие пути между станциями    |
| `getCommonStationComponentIds()` | Возвращает общие сектора двух станций     |

Пример использования:

```typescript
import { createGrid, areStationsConnected } from '@robots/simulation';
import type { GridConfig } from '@robots/simulation';

function checkConnectivity(config: GridConfig) {
  const result = createGrid(config);

  if (!result.success) {
    return result.errors;
  }

  return areStationsConnected(result.grid, 'station-1', 'station-2');
}
```

`createGrid()` возвращает `CreateGridResult`:

- При успехе — `success: true` и подготовленную карту `grid`.
- При ошибке — `success: false` и массив ошибок `errors`.

Индекс связности рассчитывается один раз и может переиспользоваться
до изменения геометрии карты или конфигурации станций.

Позиции роботов и резервирования маршрутов не влияют
на статическую связность.

### Состояние и события

`SimulationState` содержит:

| Поле           | Описание                   |
| -------------- | -------------------------- |
| `tick`         | Текущий тик симуляции      |
| `config`       | Конфигурация симуляции     |
| `grid`         | Карта с индексом связности |
| `robotConfigs` | Конфигурации роботов       |
| `robots`       | Текущие состояния роботов  |
| `routes`       | Активные маршруты          |
| `tasks`        | Задания                    |

Параметры конфигурации:

| Параметр             | Описание                                  |
| -------------------- | ----------------------------------------- |
| `cargoHandlingTicks` | Длительность погрузки и разгрузки в тиках |
| `maxSearchTicks`     | Горизонт поиска маршрута                  |

Причины неуспешного поиска маршрута различаются: `NO_PATH` — статическая недостижимость, `BLOCKED` — блокировка движения (в том числе неподвижными роботами), `SEARCH_LIMIT` — достижение горизонта поиска без найденного маршрута после исключения известных блокировок. Для активного задания временная блокировка соответствует `waitingReason: 'BLOCKED'`, а исчерпание горизонта — `waitingReason: 'WAITING_FOR_PATH'`. Подробности описаны в [ARCHITECTURE.md](./ARCHITECTURE.md#результаты-поиска).

Движок не запускает собственный таймер. Вызывающая сторона хранит актуальный `state`, заменяет его только при успешном результате и не изменяет его вручную.

События доступны в `events`; их тип определяется полем `event.type` (`SimulationEvent`).

## Пример запуска

Пример полного цикла: создание склада, добавление задания и выполнение тиков до завершения задания.

Координаты отсчитываются от нуля. Станции обслуживаются на указанных `serviceCells`; движок получает уже сформированные клетки обслуживания. В обычной карте склада это доступные ортогональные соседи станции, без диагоналей.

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
        serviceCells: [{ x: 2, y: 2 }],
      },
      {
        id: 'delivery',
        serviceCells: [{ x: 7, y: 5 }],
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
