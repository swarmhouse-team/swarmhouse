// Файлы в app/ только связывают маршрут Next со страницей из слоя FSD `pages`.
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';

import { routing } from '@/shared/i18n';
import { MapEditor } from '@/pages/map-editor';

export default async function Page({ params }: PageProps<'/[locale]/map-editor/[roomId]'>) {
  const { locale, roomId } = await params;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }

  return <MapEditor roomId={roomId} />;
}
