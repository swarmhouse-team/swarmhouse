# Design

## Context

- Текущий виджет `apps/web/src/widgets/warehouse-map` состоит из `warehouse-map.tsx` (компонент с тулбаром, сводкой и зумом внутри), `ui/map-canvas/map-canvas.tsx` (Stage с сеткой «+» и масштабом через `zoom`) и `model/warehouse-map-store.ts` (Zustand-стор `createScopedStore` с `ZOOM_STEPS = [0.5 … 2]`).
- Страница `pages/warehouse-editor/ui/map-editor.tsx` уже монтирует `<WarehouseMap map={validWarehouseMap} />`.
- Контракт `warehouseMapBodySchema` из `@robots/shared`: `width`, `height`, `obstacles: {x, y}[]`, `robots: {id, name, x, y}[]`, `stations: {id, name, x, y}[]`.
- `konva` 10 и `react-konva` 19 уже в зависимостях `apps/web`. Storybook в репозитории отсутствует.
- Хук `useElementWidth` (`shared/lib/hooks/use-element-width.ts`) уже использует `ResizeObserver`.
- Правила: FSD (`steiger`), Zustand через `@/shared/lib/store`, `'use client'` в UI-файлах, `index.ts` как публичный API слайса.

## Goals / Non-Goals

**Goals:**

- Виджет, который переиспользуется на странице редактора, в превью списка и в диспетчерской без изменений в самом виджете.
- Зум и перетаскивание без рывков, карта всегда в границах, холст адаптируется к контейнеру.
- Чистая математика зума и границ в `lib/`, покрыта юнит-тестами без Konva.

**Non-Goals:**

- Редактирование объектов (размещение, перемещение, удаление) и отправка команд на сервер.
- Тулбар инструментов как рабочий инструмент: в этом изменении он остаётся визуальным.
- Тултипы в обычном режиме (в ТЗ не описаны, в превью запрещены).

## Decisions

### 1. Структура слайса

```text
widgets/warehouse-map/
├── index.ts                       # публичный API: WarehouseMap, WarehouseMapPreview (dynamic), useWarehouseMapZoom
├── lib/
│   ├── viewport.ts                # чистые функции: fitScale, clampPosition, zoomAtPoint, centerOffset
│   └── viewport.spec.ts
├── model/
│   ├── warehouse-map-store.ts     # Zustand (createScopedStore): zoom, position, selectedId, действия
│   └── warehouse-map-store.spec.tsx
├── ui/
│   ├── warehouse-map.tsx          # интерактивный режим
│   ├── warehouse-map-preview.tsx  # variant preview (memo, IntersectionObserver)
│   ├── warehouse-map.dynamic.tsx  # dynamic(..., { ssr: false }) для обоих режимов
│   ├── map-canvas/map-canvas.tsx  # Stage + слои
│   └── warehouse-map.stories.tsx  # Storybook
```

Публичный API через `index.ts`: `WarehouseMap` и `WarehouseMapPreview` (обе dynamic), `useWarehouseMapZoom`, типы пропсов.

### 2. Координаты и масштаб

- Клетка имеет логический размер `CELL = 32` px. Мировая координата клетки: `x * CELL`, `y * CELL`. Мировой размер карты: `width * CELL` × `height * CELL`. Поля вокруг сетки из текущей заглушки в геометрии не участвуют.
- `zoom` — множитель мира. Минимум — `fitScale` (карта целиком в контейнере), максимум — `3`. Значения между ними непрерывные, а не шаги. Старые `ZOOM_STEPS` в сторе удаляются, спек-тест под них переписывается.
- Позиция карты `(offsetX, offsetY)` в пикселях холста. Если карта меньше контейнера по оси, она центрируется; если больше, ограничивается так, чтобы край карты не уходил внутрь холста.

### 3. Зум колесом относительно курсора

- `onWheel` на `Stage`: `zoomAtPoint(prevZoom, nextZoom, pointer, offset)` сохраняет точку мира под курсором.
- Шаг: `nextZoom = clamp(prevZoom * (deltaY < 0 ? 1.1 : 1/1.1), fitScale, 3)`.
- После каждого изменения `clampPosition` применяет границы.
- `preventDefault` на wheel, чтобы страница не скроллилась при зуме карты.

### 4. Перетаскивание

- Перетаскивание через `dragBoundFunc` на группе карты, а не через `Stage.draggable`: так границы применяются той же функцией `clampPosition`.
- Перетаскивание не начинается, если клик пришёл по объекту (объекты не перетаскиваются в этом изменении).

### 5. Слои

- `Layer listening={false}`: сетка «+» (как сейчас в `map-canvas.tsx`), перерисовывается только при смене `width`, `height` или `zoom`.
- `Layer`: препятствия (`Rect`) и станции (`Rect` синий + `Text` с подписью).
- `Layer`: роботы (`Circle` оранжевый + `Text` с именем). Отдельный слой нужен, чтобы роботы перерисовывались при движении без пересборки объектов.
- Выделение: `Rect` без заливки с обводкой вокруг выбранного объекта, на отдельном слое поверх объектов.

Под «отдельно» из ТЗ понимаются три слоя: сетка, объекты и роботы. Рамка выделения относится к слою объектов.

### 6. Размер холста через ResizeObserver

- Добавляем `useElementSize` в `shared/lib/hooks` рядом с `useElementWidth`; хук возвращает `{ width, height }`.
- Существующий `useElementWidth` не меняем.
- При изменении размера контейнера пересчитываются `fitScale` и границы, при этом сохраняется центр видимой области.

### 7. API зума

Стор (`createScopedStore`, один экземпляр на `Provider`) отдаёт:

```ts
interface WarehouseMapZoomApi {
  zoom: number; // текущий масштаб, 1 = 100%
  canZoomIn: boolean;
  canZoomOut: boolean;
  zoomIn: () => void; // шаг ×1.25, не больше 3
  zoomOut: () => void; // шаг /1.25, не меньше MIN_ZOOM = 0.25
  fit: () => void; // карта целиком
}
```

`useWarehouseMapZoom()` возвращает этот API внутри `Provider`. Футер страницы стоит вне виджета, поэтому общий `Provider` виджета оборачивает и холст, и футер (см. открытый вопрос 4). Внешние контролы не считают процент сами: значение `zoom` приходит из API.

### 8. Варианты: interactive и preview

- `variant="interactive"` (по умолчанию): события, зум, перетаскивание, выделение, тултипы.
- `variant="preview"`: `Stage` с `listening={false}` на всех слоях, без обработчиков. `fitScale` считается один раз по размеру контейнера. Компонент обёрнут в `memo` по `map`, `width` и `height`.
- Рендер превью откладывается до `IntersectionObserver` (`isIntersecting`). Пока карта не видна, показывается пустой контейнер нужного размера, чтобы вёрстка не прыгала.

### 9. Dynamic-импорт

- `warehouse-map.dynamic.tsx` содержит `dynamic(() => import('./warehouse-map'), { ssr: false, loading })` и аналогичный вызов для `warehouse-map-preview`.
- В `index.ts` экспортируются только dynamic-обёртки. Прямой импорт `warehouse-map.tsx` из страницы не используется.

### 10. Konva.pixelRatio

- `Konva.pixelRatio` — глобальная настройка Konva. Если выставить её в `1` в превью, она станет `1` и на странице редактора.
- Решение (проверено по исходникам konva 10): `Layer` создаёт канвас с `Konva.pixelRatio` в момент создания и не принимает `pixelRatio` в пропсах. Проп `pixelRatio` у `Stage` используется только при экспорте (`toDataURL`), на экран не влияет. Поэтому превью ставит `canvas.setPixelRatio(1)` на канвас своего слоя через ref. Глобальный `Konva.pixelRatio` не меняется, восстанавливать его не нужно.

### 11. Storybook

- В репозитории Storybook отсутствует, поэтому его добавление — новая зависимость. До подтверждения установку не делаем.
- Предлагаемый вариант: Storybook 8/9 с `@storybook/nextjs-vite` в `apps/web/.storybook`, скрипт `storybook` в `apps/web/package.json`.
- Истории: `Interactive` (фикстура, зум и перетаскивание) и `Preview` (фикстура, `variant="preview"`, карточка 360×240).
- Фикстура для Storybook: `packages/shared/src/fixtures/warehouse-map-mock.ts`, 20×20, 3 робота (R1, R2, R3), 3 станции (Пр, Уп, Ап), препятствия как в макете. `validWarehouseMap` остаётся для страницы и тестов.
- В RTL-тестах Konva не рендерится: тестируются чистые функции и стор.

### 12. Тесты

- `lib/viewport.spec.ts`: `fitScale`, `clampPosition` (маленькая карта центрируется, большая не уходит за край), `zoomAtPoint` (точка под курсором не меняется), пределы 3× и `fitScale`.
- `model/warehouse-map-store.spec.tsx`: переписать под непрерывный зум и API (`zoomIn`, `zoomOut`, `fit`).
- RTL-тест страницы: футер показывает процент из API, кнопки «−», «+», «вписать» вызывают API. Konva в jsdom мокается через `vi.mock('react-konva')`.

### 13. Git и ветка

Текущая рабочая копия ветки `SWARMHOUSE-28` содержит чужие незакоммиченные изменения (`eslint.config.mjs`, `icon.tsx`, фикстуры, часть `map-editor` openspec). Порядок работы:

1. Пока ветку не утвердили, работаем в той же рабочей копии без коммитов.
2. Когда ветка утверждена: `git switch -c <имя-ветки>`. Незакоммиченные изменения переходят в новую ветку вместе с файлами.
3. Коммитим только файлы этого изменения через `git add <путь>` (`openspec/changes/warehouse-map-widget`, `apps/web/src/widgets/warehouse-map` и т.д.), не `git add -A`. Чужие правки коммитятся отдельно или остаются в рабочей копии.
4. По `CLAUDE.md`: прямой пуш в `main` запрещён, только PR; коммиты маленькие, по зонам ответственности.

## Risks / Trade-offs

- [Storybook — новая зависимость] → Подтвердить до установки. Без подтверждения истории не добавляются, остальная часть реализуется.
- [Глобальный `Konva.pixelRatio`] → Изолировать в превью и проверить на странице редактора (задача 4.2).
- [Расхождение с макетом по данным] → Макет показывает 3 станции и 3 робота, `validWarehouseMap` — 2 и 2. Для Storybook добавляется отдельная фикстура (п. 11).
- [Тулбар и сводка сейчас внутри виджета] → При переносе в страницу поведение не меняется, но состав виджета меняется (задача 3.3).
- [`position` в ТЗ vs `x`/`y` в контракте] → Берём `x`/`y` из контракта, как зафиксировано в `openspec/changes/map-editor`.
- [Производительность при большом числе объектов] → На 20×20 с 400 клетками проблемы нет. Если понадобится, объекты объединяются в один `Shape`, но сейчас это не делаем.

## Migration Plan

1. Добавить `lib/viewport.ts` и юнит-тесты (без UI).
2. Переписать стор на непрерывный зум и API.
3. Добавить `useElementSize` в `shared/lib/hooks`.
4. Собрать `map-canvas` с тремя слоями, `warehouse-map` (interactive), `warehouse-map-preview` и `warehouse-map.dynamic`.
5. Подключить виджет в слот страницы; футер страницы подключить к API зума.
6. Добавить Storybook (после подтверждения) и истории.
7. Проверки: `vitest`, `steiger ./src`, ESLint, `typecheck`, `build`.
8. Откат: вернуть предыдущую версию `apps/web/src/widgets/warehouse-map` из git (`git checkout -- apps/web/src/widgets/warehouse-map`).

## Open Questions

1. **Storybook.** Подтвердить добавление Storybook как новой зависимости (версия и builder). Без подтверждения истории не реализуются.
2. **`position` vs `x`/`y`.** В ТЗ сказано «координаты берутся из `position`». В контракте `WarehouseMapBody` есть `x`/`y` у элементов верхнего уровня, а `position` встречается только в командах редактирования. Предлагается `x`/`y`. Подтвердить.
3. **Тулбар и сводка.** Оставить их внутри виджета или перенести в страницу? Предлагается перенести в страницу: это элементы редактора, а не карты, и превью их не нужны.
4. **Контракт API зума.** Предлагается `Provider` виджета и хук, которым страница пользуется в футере. Альтернатива: императивный `ref` через `forwardRef`. Выбрать на ревью.

- Это проверяется в задаче 4.2, а не утверждается здесь.
