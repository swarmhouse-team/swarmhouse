import type { Loader } from '@storybook/nextjs';
import { http, HttpResponse, type RequestHandler } from 'msw';
import { setupWorker } from 'msw/browser';

/** Моки API истории: `parameters: { msw: [http.get('/api/warehouses', …)] }`. */
export type MswParameters = { msw?: RequestHandler[] };

/** Запрос без мока получает 501 и не уходит в настоящий бэкенд. */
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
