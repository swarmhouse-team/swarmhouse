import '../src/app/styles/globals.css';

import { withThemeByClassName } from '@storybook/addon-themes';
import type { Decorator, Loader, Preview } from '@storybook/nextjs';
import { toast, Toaster } from '@robots/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { useSessionStore, type SessionStatus } from '@/entities/session';
import { useQueryClientWithI18n } from '@/shared/api';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@/shared/config';
import { LocalIntlProvider, UiIntlProvider } from '@/shared/i18n';

import { mswLoader } from './msw';

/** Как в приложении: QueryClient с тостами на текущем языке. Новый на каждую историю. */
function QueryProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClientWithI18n();
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

/**
 * Провайдеры приложения (см. src/app/providers): словари next-intl, тексты UI kit, TanStack Query.
 * Язык переключается в тулбаре, часовой пояс — UTC, чтобы даты не зависели от машины.
 */
const withAppProviders: Decorator = (Story, { globals, id }) => {
  const locale = (globals.locale ?? DEFAULT_LOCALE) as Locale;

  return (
    <LocalIntlProvider locale={locale} timeZone="UTC">
      <UiIntlProvider>
        <QueryProvider key={id}>
          <Story />
          <Toaster />
        </QueryProvider>
      </UiIntlProvider>
    </LocalIntlProvider>
  );
};

/**
 * Состояние сессии без обращения к API: `parameters.session = 'authenticated'`.
 * По умолчанию — гость.
 */
const sessionLoader: Loader = ({ parameters }) => {
  const status = (parameters.session ?? 'anonymous') as SessionStatus;
  useSessionStore.setState({
    status,
    accessToken: status === 'authenticated' ? 'storybook-access-token' : null,
  });
  return {};
};

/** Тосты живут в глобальном состоянии sonner: закрываем оставшиеся от прошлой истории. */
const toastLoader: Loader = () => {
  toast.dismiss();
  return {};
};

const preview: Preview = {
  parameters: {
    // Компоненты написаны под App Router: next/navigation мокается Storybook.
    nextjs: { appDirectory: true },
    controls: {
      matchers: { color: /(background|color)$/i, date: /Date$/i },
    },
    // Нарушения доступности — на вкладке Accessibility каждой истории.
    a11y: { test: 'todo' },
  },
  globalTypes: {
    locale: {
      description: 'Язык интерфейса',
      toolbar: {
        title: 'Язык',
        icon: 'globe',
        items: LOCALES.map((value) => ({ value, title: value.toUpperCase() })),
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: DEFAULT_LOCALE },
  loaders: [mswLoader, sessionLoader, toastLoader],
  decorators: [
    withAppProviders,
    // Тёмная тема — класс `.dark` на <html>, как в theme.css UI kit.
    withThemeByClassName({ themes: { light: '', dark: 'dark' }, defaultTheme: 'light' }),
  ],
  tags: ['autodocs'],
};

export default preview;
