# @robots/simulation

**SWARMHOUSE · Версия 0.1.0 · MVP**

Независимый движок симуляции автоматизированного склада на TypeScript. Управляет мобильными роботами, распределяет задания на транспортировку грузов, планирует маршруты и выполняет дискретные шаги симуляции.

- [Подключение](#подключение)
- [Публичный API](#публичный-api)
- [Пример запуска](#пример-запуска)

Внутреннее устройство описано в [ARCHITECTURE.md](./ARCHITECTURE.md).

## Подключение

Пакет расположен в `packages/simulation` внутри pnpm monorepo SWARMHOUSE. Не имеет runtime-зависимостей от NestJS, Next.js, базы данных, сети или системного времени.

Из корня репозитория:

```bash
pnpm install
pnpm --filter @robots/simulation build
pnpm --filter @robots/simulation test
pnpm --filter @robots/simulation test:typecheck
```

Для подключения к `@robots/api` в его `package.json` необходимо добавить workspace-зависимость:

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
import type { SimulationState, ApiCommand } from '@robots/simulation';
```

Пакет является приватным workspace-пакетом.

## Публичный API

Версия движка доступна через `ROBOT_ENGINE_VERSION` (`0.1.0`).

| Функция                    | Назначение                              | Изменяет tick   |
| -------------------------- | --------------------------------------- | --------------- |
| `createSimulation(config)` | Создаёт начальное состояние             | Устанавливает 0 |
| `dispatch(state, command)` | Выполняет внешнюю команду               | Нет             |
| `step(state)`              | Планирует действия и выполняет один тик | +1 при успехе   |

### createSimulation

```ts
createSimulation(config: SimulationInitConfig): CreateSimulationResult
```

```ts
type SimulationInitConfig = {
  grid: Grid;
  robotConfigs: readonly RobotConfig[];
  config: SimulationConfig;
};
```

При успехе возвращает `{ success: true, state }`, при ошибке — `{ success: false, errors }`.

Проверяются конфигурация, размеры карты, препятствия, станции, клетки обслуживания, идентификаторы роботов, начальные и домашние позиции и направления, дублирующиеся позиции и идентификаторы в предусмотренных проверках.

Начальное состояние:

- `tick = 0`;
- все роботы имеют статус `idle`;
- маршруты и задания пусты.

### dispatch

```ts
dispatch(state: SimulationState, command: ApiCommand): CommandResult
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

Поддерживаемые команды:

- `CREATE_TASK` — добавляет задание со статусом `queued`. ID должен быть уникальным; станции должны существовать и различаться.
- `FAULT_ROBOT` — переводит робота в `fault` и отменяет его активный маршрут.
  - `TO_PICKUP` — задание возвращается в конец очереди.
  - `LOADING` — погрузка прерывается, её прогресс сбрасывается, задание возвращается в конец очереди.
  - `TO_DELIVERY` — задание и груз сохраняются за роботом.
  - `UNLOADING` — задание, груз и оставшееся время разгрузки сохраняются.
  - Возвращённое в очередь задание может быть назначено любому доступному роботу.
  - Неисправный робот остаётся физическим препятствием на карте.
- `RESTORE_ROBOT` — восстанавливает неисправного робота.
  - Робот без активного задания переходит в `idle` и становится доступным для назначения нового задания.
  - Робот в фазе `TO_DELIVERY` переходит в `waiting` для перепланирования маршрута.
  - Робот в фазе `UNLOADING` переходит в `busy` и продолжает разгрузку.
  - Восстановление робота с недоставленным грузом по заданию со статусом `failed` запрещено.

При успехе возвращает `{ success: true, state, events }`, при ошибке — `{ success: false, error }`.

Время не продвигается. Команды можно выполнять между тиками, в том числе добавлять задания во время симуляции.

```ts
const result = dispatch(state, {
  type: 'FAULT_ROBOT',
  robotId: 'robot-1',
});

if (result.success) {
  state = result.state;
}
```

Внутренние команды назначения маршрутов, смены статусов и фаз не входят в публичный API.

### step

```ts
step(state: SimulationState): StepResult
```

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

`OrchestratorError` является внутренним типом, доступным через структуру `StepResult`, а не отдельным корневым экспортом.

При ошибке промежуточное состояние и события не возвращаются как успешный результат. Вызывающая сторона сохраняет исходное состояние. Ранее успешно выполненные внешние команды не отменяются.

### Состояние и события

`SimulationState` содержит:

| Поле           | Описание                  |
| -------------- | ------------------------- |
| `tick`         | Текущий тик симуляции     |
| `config`       | Конфигурация симуляции    |
| `grid`         | Карта склада              |
| `robotConfigs` | Конфигурации роботов      |
| `robots`       | Текущие состояния роботов |
| `routes`       | Активные маршруты         |
| `tasks`        | Задания                   |

Параметры конфигурации:

| Параметр             | Описание                                  |
| -------------------- | ----------------------------------------- |
| `cargoHandlingTicks` | Длительность погрузки и разгрузки в тиках |
| `maxSearchTicks`     | Горизонт поиска маршрута                  |

Движок не запускает собственный таймер. Вызывающая сторона хранит актуальный `state`, заменяет его только при успешном результате и не изменяет его вручную.

События доступны в `events`; их тип определяется полем `event.type` (`SimulationEvent`).

## Пример запуска

Пример полного цикла: создание склада, добавление задания и выполнение тиков до завершения задания.

Координаты отсчитываются от нуля. Станции обслуживаются на указанных `serviceCells`.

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

// Создание задания
const created = dispatch(state, {
  type: 'CREATE_TASK',
  task: {
    id: 'task-1',
    pickupStationId: 'pickup',
    deliveryStationId: 'delivery',
  },
});

if (!created.success) {
  throw new Error(JSON.stringify(created.error));
}

state = created.state;

console.log(created.events);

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
