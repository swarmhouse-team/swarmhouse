import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';

import { RequireSession } from '@/app/layout';
import { ProfilePage } from '@/pages/profile';
import { routing } from '@/shared/i18n';

export default async function Page({ params }: PageProps<'/[locale]/profile'>) {
  const { locale } = await params;
  if (hasLocale(routing.locales, locale)) {
    setRequestLocale(locale);
  }

  return (
    <RequireSession>
      <ProfilePage />
    </RequireSession>
  );
}
