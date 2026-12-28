# Tasks

## 1. Геометрия и математика зума

- [x] 1.1 Создать `widgets/warehouse-map/lib/viewport.ts`: `fitScale`, `clampZoom`, `wheelZoom`, `centerOffset`, `centeredPosition`, `clampPosition` (только для превью), `zoomAtPoint`; константы `CELL = 32`, `MAX_ZOOM = 3`, `MIN_ZOOM = 0.25`, `WHEEL_STEP = 1.1` — проверка: `pnpm --filter @robots/web test` проходит
- [x] 1.2 Юнит-тесты `lib/viewport.spec.ts`: карта меньше холста центрируется; большая карта не ограничивается при `centeredPosition`; точка под курсором не смещается при `zoomAtPoint`; зум в пределах `MIN_ZOOM`…`MAX_ZOOM` — проверка: тесты зелёные

## 2. Хуки и стор

- [x] 2.1 Добавить `useElementSize` в `apps/web/src/shared/lib/hooks` (ширина и высота через `ResizeObserver`) — проверка: тест хука с мокнутым `ResizeObserver`
- [x] 2.2 Переписать `model/warehouse-map-store.ts` через `createScopedStore`: `zoom` (непрерывный), `position` (без ограничения границами), `selectedId`, действия `zoomIn`, `zoomOut`, `center`, `pan`, `setPosition`, `setViewport`, `zoomAt` — проверка: `warehouse-map-store.spec.tsx` проходит
- [x] 2.3 Экспортировать хук `useWarehouseMapZoom` (API: `zoom`, `canZoomIn`, `canZoomOut`, `zoomIn`, `zoomOut`, `center`) из `index.ts` — проверка: typecheck проходит

## 3. Интерактивный виджет

- [x] 3.1 Создать `ui/map-canvas/map-canvas.tsx` с тремя слоями: сетка (`listening={false}`), объекты (препятствия, станции `Rect` + `Text`), роботы (`Circle` + `Text`); выделение — рамка `Rect` без заливки — проверка: RTL-тест с мокнутым `react-konva` рендерит три слоя
- [x] 3.2 Создать `ui/warehouse-map.tsx`: `Stage` на размер контейнера через `useElementSize`; `draggable={false}` (Konva не тянет карту левой кнопкой); перетаскивание правой кнопкой вручную (`mousedown`/`mousemove`/`mouseup`); двухпальцевая прокрутка (wheel без `ctrlKey`) панорамирует; щипок (`ctrlKey`) зумит относительно курсора; `onContextMenu` отключён — проверка: `ui/warehouse-map.spec.tsx`
- [x] 3.3 Выделение по клику левой кнопкой (`button === 0`), клик по пустому месту снимает выделение — проверка: тест `map-canvas.spec.tsx`
- [x] 3.4 Убрать из `warehouse-map.tsx` тулбар, сводку и `EditorZoom` (переносятся в страницу, см. задачу 5.2) — проверка: виджет не содержит кнопок зума и сводки
- [x] 3.5 Подключить `warehouse-map.dynamic.tsx` с `dynamic(..., { ssr: false })` — проверка: сборка `next build` проходит

## 4. Превью

- [x] 4.1 Создать `ui/warehouse-map-preview.tsx`: `variant="preview"`, `Stage` с `listening={false}`, без обработчиков и анимаций, карта целиком вписана в контейнер, обёрнут в `memo` — проверка: тест `warehouse-map-preview.spec.tsx`
- [x] 4.2 Настроить `Konva.pixelRatio` только для канваса превью через `canvas.setPixelRatio(1)` — проверка: глобальное значение не меняется
- [x] 4.3 Рендер по `IntersectionObserver` (`isIntersecting`), до этого — пустой контейнер нужного размера — проверка: тест `warehouse-map-preview.spec.tsx`
- [x] 4.4 Экспортировать `WarehouseMapPreview` (dynamic) из `index.ts` — проверка: typecheck

## 5. Интеграция в страницу редактора

- [x] 5.1 Заменить заглушку в центральном слое `pages/warehouse-editor/ui/map-editor.tsx` на `WarehouseMap` (dynamic) с `validWarehouseMap` — проверка: тест `map-editor.spec.tsx`
- [x] 5.2 Футер страницы (`−`, `%`, `+`, «центрировать») подключён к `useWarehouseMapZoom` внутри `Provider` виджета — проверка: кнопки вызывают API, процент совпадает с `zoom`
- [ ] 5.3 Проверить вручную на `/ru/warehouses/[roomId]`: зум щипком относительно курсора, правая кнопка тянет карту, левая выделяет и не двигает карту, двухпальцевый свайп панорамирует, карта уходит за края без возврата, кнопка «центрировать» ставит 100% по центру, холст подстраивается под размер окна (не выполнено: ручная проверка в браузере не проводилась)

## 6. Фикстуры и Storybook

- [x] 6.1 Фикстура `packages/shared/src/fixtures/warehouse-map-mock.ts` с `warehouseMapMock` (20×20, роботы, станции, препятствия) экспортирована через `fixtures/index.ts` — проверка: `warehouse-map-mock.spec.ts` проходит
- [ ] 6.2 Подтвердить добавление Storybook (открытый вопрос 1 в design.md) — не выполнено
- [ ] 6.3 Настроить Storybook в `apps/web/.storybook` и скрипт `storybook` в `apps/web/package.json` — не выполнено, Storybook не установлен
- [ ] 6.4 Создать `ui/warehouse-map.stories.tsx` с историями `Interactive` и `Preview` на фикстуре — не выполнено
- [ ] 6.5 Если `steiger` ругается на `*.stories.tsx` — исключить их в `steiger.config.mjs` — не выполнено (зависит от 6.4)

## 7. Проверки и git

- [x] 7.1 Запустить `pnpm --filter @robots/web lint:fsd` (steiger) — проверка: нарушений слоёв и сегментов нет
- [x] 7.2 Запустить ESLint и `pnpm --filter @robots/web typecheck` — проверка: код возврата 0
- [x] 7.3 Запустить `pnpm --filter @robots/web test` — проверка: все тесты зелёные
- [x] 7.4 Запустить `pnpm --filter @robots/web build` — проверка: сборка без ошибок SSR
- [ ] 7.5 Коммиты только по путям этого изменения (не `git add -A`) — проверка: `git status` не содержит чужих файлов в коммите

## Workflow follow-up

- Архивировать `warehouse-map-widget` после мержа PR, чтобы delta-спеки попали в `openspec/specs/`.
- Открытые вопросы из design.md закрыть до старта задач 6.x.
