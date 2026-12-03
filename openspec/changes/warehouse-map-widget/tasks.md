# Tasks

## 1. Геометрия и математика зума

- [ ] 1.1 Создать `widgets/warehouse-map/lib/viewport.ts`: `fitScale`, `clampPosition`, `zoomAtPoint`, `centerOffset`, константы `CELL = 32`, `MAX_ZOOM = 3`, `WHEEL_STEP = 1.1` — проверка: `pnpm --filter @robots/web test` проходит
- [ ] 1.2 Юнит-тесты `lib/viewport.spec.ts`: карта меньше контейнера центрируется; большая карта не уходит за край; точка под курсором не смещается при `zoomAtPoint`; зум не меньше `fitScale` и не больше `3` — проверка: тесты зелёные

## 2. Хуки и стор

- [ ] 2.1 Добавить `useElementSize` в `apps/web/src/shared/lib/hooks` (ширина и высота через `ResizeObserver`, по аналогии с `useElementWidth`) — проверка: тест хука с мокнутым `ResizeObserver`
- [ ] 2.2 Переписать `model/warehouse-map-store.ts` через `createScopedStore`: `zoom` (непрерывный), `position`, `selectedId`, действия `zoomIn`, `zoomOut`, `fit`, `setViewport`, `pan`, `zoomAt`; удалить `ZOOM_STEPS` — проверка: `warehouse-map-store.spec.tsx` переписан и проходит
- [ ] 2.3 Экспортировать хук `useWarehouseMapZoom` (API: `zoom`, `canZoomIn`, `canZoomOut`, `zoomIn`, `zoomOut`, `fit`) из `index.ts` — проверка: typecheck проходит

## 3. Интерактивный виджет

- [ ] 3.1 Создать `ui/map-canvas/map-canvas.tsx` с тремя слоями: сетка (`listening={false}`), объекты (препятствия `Rect`, станции `Rect` + `Text`), роботы (`Circle` + `Text`); выделение — рамка `Rect` без заливки — проверка: в RTL-тесте с мокнутым `react-konva` рендерятся все три слоя
- [ ] 3.2 Создать `ui/warehouse-map.tsx`: `Stage` на размер контейнера через `useElementSize`; `onWheel` с зумом относительно курсора и `preventDefault`; перетаскивание через `dragBoundFunc` с `clampPosition`; клик по объекту выделяет его — проверка: поведение покрыто тестами `lib/viewport.spec.ts`, вручную: колесо и перетаскивание работают
- [ ] 3.3 Убрать из `warehouse-map.tsx` тулбар, сводку и `EditorZoom` (переносятся в страницу, см. задачу 5.2) — проверка: виджет не содержит кнопок зума и сводки
- [ ] 3.4 Подключить `warehouse-map.dynamic.tsx` с `dynamic(..., { ssr: false })` — проверка: страница `/ru/warehouses/[roomId]` открывается без ошибок SSR

## 4. Превью

- [ ] 4.1 Создать `ui/warehouse-map-preview.tsx`: `variant="preview"`, `Stage` с `listening={false}`, без обработчиков и анимаций, карта целиком вписана в контейнер, обёрнут в `memo` — проверка: компонент рендерится без `onWheel`, `onMouseDown`, `Transformer`
- [ ] 4.2 Настроить `Konva.pixelRatio = 1` без влияния на страницу редактора (через проп `pixelRatio` либо восстановление значения при размонтировании) — проверка: на `/ru/warehouses/[roomId]` после монтирования превью значение совпадает с исходным
- [ ] 4.3 Рендер по `IntersectionObserver` (`isIntersecting`), до этого — пустой контейнер нужного размера — проверка: тест хука, рендер не запускается без пересечения
- [ ] 4.4 Экспортировать `WarehouseMapPreview` (dynamic) из `index.ts` — проверка: typecheck

## 5. Интеграция в страницу редактора

- [ ] 5.1 Заменить заглушку в центральном слоте `pages/warehouse-editor/ui/map-editor.tsx` на `WarehouseMap` (dynamic) с `validWarehouseMap` — проверка: страница показывает карту без ошибок
- [ ] 5.2 Футер страницы (`−`, `%`, `+`, «вписать») подключить к `useWarehouseMapZoom` внутри `Provider` виджета (см. design.md, решение 7) — проверка: RTL-тест: кнопки вызывают API, процент совпадает с `zoom`
- [ ] 5.3 Проверить вручную на `/ru/warehouses/[roomId]`: зум колесом относительно курсора, перетаскивание, карта не уходит за края, холст подстраивается под размер окна

## 6. Фикстуры и Storybook

- [ ] 6.1 Добавить `packages/shared/src/fixtures/warehouse-map-mock.ts` с 20×20, 3 роботами (R1, R2, R3), 3 станциями (Пр, Уп, Ап) и препятствиями как в макете; экспорт через `fixtures/index.ts` — проверка: фикстура проходит `warehouseMapBodySchema.parse`
- [ ] 6.2 Подтвердить добавление Storybook (открытый вопрос 1 в design.md). Без подтверждения пункты 6.3–6.5 не выполняются
- [ ] 6.3 Настроить Storybook в `apps/web/.storybook` и скрипт `storybook` в `apps/web/package.json` — проверка: `pnpm --filter @robots/web storybook` запускается
- [ ] 6.4 Создать `ui/warehouse-map.stories.tsx` с историями `Interactive` и `Preview` на фикстуре — проверка: обе истории открываются в Storybook без ошибок
- [ ] 6.5 Если `steiger` ругается на `*.stories.tsx` — исключить их в `steiger.config.mjs` по аналогии с `*.spec.tsx` — проверка: `steiger ./src` проходит

## 7. Проверки и git

- [ ] 7.1 Запустить `pnpm --filter @robots/web lint:fsd` (steiger) — проверка: нарушений слоёв и сегментов нет
- [ ] 7.2 Запустить ESLint и `pnpm --filter @robots/web typecheck` — проверка: код возврата 0
- [ ] 7.3 Запустить `pnpm --filter @robots/web test` — проверка: все тесты зелёные
- [ ] 7.4 Запустить `pnpm --filter @robots/web build` — проверка: сборка без ошибок SSR
- [ ] 7.5 После утверждения ветки: `git switch -c <имя-ветки>`, коммиты только по путям этого изменения (не `git add -A`) — проверка: `git status` не содержит чужих файлов в коммите

## Workflow follow-up

- Архивировать `warehouse-map-widget` после мержа PR, чтобы delta-спеки попали в `openspec/specs/`.
- Открытые вопросы из design.md закрыть до старта задач 6.x и 5.2.
