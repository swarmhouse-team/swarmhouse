# Tasks

## 1. Моковые данные

- [x] 1.1 Фикстура карты склада в `packages/shared/src/fixtures/warehouse-map-mock.ts` (`warehouseMapMock`, 20×20, координаты в полях `x`/`y`) экспортирована через `fixtures/index.ts`; отдельная фикстура `validWarehouseMap` не вводилась — проверка: `warehouse-map-mock.spec.ts` проходит
- [x] 1.2 Сводка (размер, станции, роботы, препятствия) считается в `pages/warehouse-editor/ui/map-editor.tsx` и отображается через `widgets/warehouse-map/ui/editor-overlays` — проверка: `map-editor.spec.tsx` проверяет «20 × 20», «3 станции», «3 робота», «48 препятствий»

## 2. Страница редактора

- [~] 2.1 Активный инструмент хранится в `widgets/warehouse-map` (`editor-toolbar`), а не в отдельном `pages/warehouse-editor/model/editor-tool-store.ts` — проверка: переключение покрыто `map-editor.spec.tsx` (клик по инструменту)
- [ ] 2.2 Шапка `editor-header.tsx` с переключателем режимов «Редактор» / «Диспетчерская» — не выполнено: переключатель режимов не реализован, шапка на странице упрощённая
- [x] 2.3 Тулбар слева с пятью инструментами и `aria-pressed` (`widgets/warehouse-map/ui/editor-toolbar/editor-toolbar.tsx`) — проверка: `map-editor.spec.tsx` проверяет `toolbar`
- [x] 2.4 Центральная область занимает свободное место и тянется вместе с окном — проверка: `warehouse-map` использует `useElementSize` (ResizeObserver); ручная проверка по окну не проводилась
- [ ] 2.5 Боковая панель `editor-side-panel.tsx` с вкладками «Добавить», «Объект», «Список», «Проверка» — не выполнено как отдельный компонент; вкладки в текущей версии не выводят содержимое
- [x] 2.6 Сводка и контролы зума «–», «%», «+», «центрировать» (`editor-overlays.tsx`) подключены к API виджета — проверка: `map-editor.spec.tsx` сверяет процент с масштабом
- [~] 2.7 Страница собрана в `pages/warehouse-editor/ui/map-editor.tsx`, экспорт через `pages/warehouse-editor/index.ts`; файла `map-editor-page.tsx` нет — проверка: `pnpm --filter @robots/web typecheck` проходит
- [x] 2.8 Маршрут `app/[locale]/warehouses/[roomId]/page.tsx` использует `MapEditor`; `app/[locale]/prototype-map/` удалён — проверка: `next build` проходит

## 3. Переводы

- [~] 3.1 Переводы ru/en для тулбара, сводки и кнопок зума в `apps/web/locales/{ru,en}.json`; «вписать» заменено на «центрировать» — проверка: ключи ru/en добавлены, отдельного теста локалей в проекте нет (ручная проверка)

## 4. Тесты и проверки

- [x] 4.1 RTL-тест `pages/warehouse-editor/ui/map-editor.spec.tsx`: тулбар, сводка, размер и счётчики из мок-карты — проверка: `vitest run src/pages/warehouse-editor` зелёный
- [x] 4.2 `steiger ./src` (FSD) — проверка: «No problems found!»
- [x] 4.3 ESLint и `typecheck` — проверка: код возврата 0

## Workflow follow-up

- Пункты 2.2 и 2.5 (шапка с переключателем режимов и отдельная панель) — отдельные задачи для следующего change, в этом change не реализованы.
