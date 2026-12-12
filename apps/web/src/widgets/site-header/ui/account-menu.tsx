'use client';

import {
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Skeleton,
} from '@robots/ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import {
  currentUserQueryKey,
  getCurrentUser,
  getUserInitials,
  useSessionStore,
} from '@/entities/session';
import { useLogout } from '@/features/auth/logout';
import { Link } from '@/shared/i18n';

export function AccountMenu() {
  const status = useSessionStore.use.status();
  const t = useTranslations();

  if (status === 'anonymous') {
    return (
      <Button asChild size="sm">
        <Link href="/login">{t('landing.header.signIn')}</Link>
      </Button>
    );
  }

  if (status === 'authenticated') {
    return <SignedInMenu />;
  }

  return (
    <div className="flex" aria-label={t('session.checking')} role="status">
      <Skeleton as="span" variant="circle" className="size-9" />
    </div>
  );
}

function SignedInMenu() {
  const t = useTranslations();
  const profile = useQuery({
    queryKey: currentUserQueryKey,
    queryFn: ({ signal }) => getCurrentUser(signal),
  });
  const signOut = useLogout();
  const user = profile.data;
  const initials = user ? getUserInitials(user.name, user.email) : '';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="group cursor-pointer rounded-full hover:bg-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring dark:hover:bg-transparent"
          aria-label={t('session.accountMenu')}
          disabled={signOut.isPending}
        >
          {profile.isPending ? (
            <Skeleton as="span" variant="circle" className="size-9 shrink-0" />
          ) : (
            <Avatar
              aria-hidden="true"
              className="group-hover:bg-primary/10 group-hover:text-primary motion-safe:transition-colors"
            >
              {initials || '…'}
            </Avatar>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href="/warehouses?filter=mine">{t('session.myWarehouses')}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/profile">{t('session.profile')}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          disabled={signOut.isPending}
          onSelect={() => signOut.mutate()}
        >
          {t('session.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
