import type { StorybookConfig } from '@storybook/nextjs';

/** Один Storybook на UI kit (packages/ui) и приложение (apps/web/src). */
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
  framework: '@storybook/nextjs',
  staticDirs: [
    '../public',
    // Воркер для моков API (msw.ts) — прямо из пакета, чтобы версия всегда совпадала.
    { from: '../node_modules/msw/lib/mockServiceWorker.js', to: '/mockServiceWorker.js' },
  ],
  core: { disableTelemetry: true },
};

export default config;
