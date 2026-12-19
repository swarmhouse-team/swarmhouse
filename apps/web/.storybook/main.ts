import type { StorybookConfig } from '@storybook/nextjs';

/**
 * Один Storybook на весь фронтенд: истории UI kit (packages/ui) и приложения (apps/web/src)
 * собираются вместе. Истории лежат рядом с компонентами, здесь — только пути к ним.
 */
const config: StorybookConfig = {
  stories: [
    {
      directory: '../../../packages/ui/src',
      files: '**/*.stories.@(ts|tsx)',
      titlePrefix: 'UI Kit',
    },
    {
      directory: '../src',
      files: '**/*.stories.@(ts|tsx)',
    },
  ],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-themes'],
  // Webpack-сборка Next: next.config.ts, алиасы tsconfig и postcss.config.mjs (Tailwind) — из apps/web.
  framework: '@storybook/nextjs',
  // ./public — mockServiceWorker.js для моков API (см. .storybook/msw.ts), ../public — иконки карты.
  staticDirs: ['./public', '../public'],
  core: { disableTelemetry: true },
};

export default config;
