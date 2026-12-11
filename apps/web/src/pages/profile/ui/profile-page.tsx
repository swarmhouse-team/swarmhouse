'use client';

import type { MeResponse } from '@robots/shared';
import {
  Avatar,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Heading,
  Text,
} from '@robots/ui';
import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';

import { currentUserQueryKey, getCurrentUser, getUserInitials } from '@/entities/session';
import { useLogout } from '@/features/auth/logout';
import { SiteHeader } from '@/widgets/site-header';

export function ProfilePage() {
  const t = useTranslations();
  const signOut = useLogout();
  const {
    data: user,
    isPending,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: currentUserQueryKey,
    queryFn: ({ signal }) => getCurrentUser(signal),
  });

  return (
    <div className="min-h-dvh bg-muted/40">
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8 sm:px-6 sm:py-10">
        <Heading level={1} className="text-2xl sm:text-3xl lg:text-4xl">
          {t('profile.title')}
        </Heading>

        {user ? (
          <PersonalDetails user={user} />
        ) : isPending ? (
          <ProfileSkeleton />
        ) : (
          <Card className="items-start gap-3 px-6">
            <Text role="alert">{t('profile.loadError')}</Text>
            <Button
              type="button"
              variant="outline"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              {t('profile.retry')}
            </Button>
          </Card>
        )}

        <Card className="flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <CardHeader>
            <CardTitle asChild>
              <Heading level={2} size="base" className="leading-none">
                {t('profile.account')}
              </Heading>
            </CardTitle>
            <CardDescription>{t('profile.accountDescription')}</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={signOut.isPending}
              onClick={() => signOut.mutate()}
            >
              {t('session.signOut')}
            </Button>
          </CardFooter>
        </Card>
      </main>
    </div>
  );
}

function PersonalDetails({ user }: { user: MeResponse }) {
  const t = useTranslations('profile');
  const format = useFormatter();
  const { name, email, createdAt } = user;

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b py-4">
        <CardTitle asChild>
          <Heading level={2} size="base" className="leading-none">
            {t('personalDetails')}
          </Heading>
        </CardTitle>
        <CardDescription>{t('personalDetailsDescription')}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col items-start gap-4 py-5 sm:flex-row sm:gap-5">
        <Avatar aria-hidden="true" className="size-14 text-lg font-semibold text-foreground">
          {getUserInitials(name, email)}
        </Avatar>
        <dl className="min-w-0 w-full space-y-3 text-sm">
          <div>
            <dt className="mb-1 font-medium">{t('name')}</dt>
            <dd className="rounded-md border px-3 py-2 wrap-anywhere">
              {name.trim() || t('nameUnknown')}
            </dd>
          </div>
          <div>
            <dt className="mb-1 font-medium">{t('email')}</dt>
            <dd className="rounded-md border bg-muted/60 px-3 py-2 wrap-anywhere">{email}</dd>
          </div>
        </dl>
      </CardContent>

      <CardFooter className="border-t py-4">
        <Text size="sm" variant="muted">
          {createdAt
            ? t('createdAt', {
                date: format.dateTime(new Date(createdAt), { dateStyle: 'long', timeZone: 'UTC' }),
              })
            : t('createdAtUnknown')}
        </Text>
      </CardFooter>
    </Card>
  );
}

function ProfileSkeleton() {
  const t = useTranslations('profile');

  return (
    <div role="status">
      <Text as="span" className="sr-only">
        {t('loading')}
      </Text>
      <Card aria-hidden="true" className="gap-0 py-0 motion-safe:animate-pulse">
        <CardHeader className="border-b py-4">
          <div className="h-4 w-32 rounded bg-muted" />
          <div className="h-4 w-44 rounded bg-muted" />
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-4 py-5 sm:flex-row sm:gap-5">
          <div className="size-14 shrink-0 rounded-full bg-muted" />
          <div className="w-full space-y-3">
            <div className="h-5 w-12 rounded bg-muted" />
            <div className="h-9 rounded bg-muted" />
            <div className="h-5 w-12 rounded bg-muted" />
            <div className="h-9 rounded bg-muted" />
          </div>
        </CardContent>
        <CardFooter className="border-t py-4">
          <div className="h-5 w-44 rounded bg-muted" />
        </CardFooter>
      </Card>
    </div>
  );
}
