import type { Loader } from '@storybook/nextjs';
import { http, HttpResponse, type RequestHandler } from 'msw';
import { setupWorker } from 'msw/browser';

/**
 * Моки API для историй. Компоненты ходят в `/api/*` через `http` из `@/shared/api`,
 * а в Storybook ответ подставляет Service Worker из `.storybook/public`:
 *
 * ```ts
 * parameters: { msw: [http.get('/api/warehouses', () => HttpResponse.json(list))] }
 * ```
 *
 * Запрос к `/api/*` без обработчика получает 501: история не стучится в настоящий бэкенд.
 */
export type MswParameters = { msw?: RequestHandler[] };

const notMocked = http.all('*/api/*', () =>
  HttpResponse.json(
    { code: 'NOT_MOCKED', message: 'Нет MSW-обработчика для этого запроса в истории' },
    { status: 501 },
  ),
);

let worker: ReturnType<typeof setupWorker> | undefined;
let started: Promise<unknown> | undefined;

export const mswLoader: Loader = async ({ parameters }) => {
  worker ??= setupWorker();
  started ??= worker.start({
    quiet: true,
    serviceWorker: { url: './mockServiceWorker.js' },
    onUnhandledFrame: 'bypass',
  });
  await started;

  const { msw = [] } = parameters as MswParameters;
  worker.resetHandlers(...msw, notMocked);
  return {};
};
