import fsd from '@feature-sliced/steiger-plugin';
import { defineConfig } from 'steiger';

export default defineConfig([
  ...fsd.configs.recommended,
  {
    // По ТЗ привязка Telegram выделена в feature, пока используется только в профиле.
    files: ['./src/features/link-telegram/**'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
  {
    // Тесты лежат рядом с кодом и не являются частью публичного API слайса.
    ignores: ['**/*.spec.ts', '**/*.spec.tsx'],
  },
  {
    // `app/providers` и `app/styles` — общепринятые сегменты слоя app.
    files: ['./src/app/**'],
    rules: { 'fsd/segments-by-purpose': 'off' },
  },
  {
    // Пока переключатель стоит только в шапке лендинга; понадобится и в шапке приложения,
    // поэтому остаётся отдельной фичей. Убрать исключение, когда появится второе место.
    files: ['./src/features/switch-locale/**'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
  {
    // Эти слайсы выделены отдельно согласно архитектуре страницы складов.
    files: [
      './src/entities/warehouse/**',
      './src/features/warehouse-create/**',
      './src/features/warehouse-delete/**',
      './src/features/warehouse-settings/**',
      './src/widgets/warehouse-list/**',
    ],
    rules: {
      'fsd/insignificant-slice': 'off',
    },
  },
  {
    // Виджет редактора карты самостоятельный: переиспользуется и будет подключаться
    // из нескольких страниц (редактор и предпросмотр). Слияние со страницей сломает слой виджетов.
    files: ['./src/widgets/warehouse-map/**'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
  {
    // Feature-слайсы описывают разные действия над одной сущностью warehouse.
    files: ['./src/features/**'],
    rules: {
      'fsd/repetitive-naming': 'off',
    },
  },
]);
