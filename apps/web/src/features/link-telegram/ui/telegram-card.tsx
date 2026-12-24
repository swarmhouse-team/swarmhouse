'use client';

import { telegramLinkTokenResponseSchema, telegramStatusSchema } from '@robots/shared';
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Icon,
  toast,
} from '@robots/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { http } from '@/shared/api';

export function TelegramCard({ userId }: { userId: string }) {
  const t = useTranslations('telegram');
  const queryClient = useQueryClient();
  const queryKey = ['telegram', 'status', userId];
  const status = useQuery({
    queryKey,
    queryFn: ({ signal }) => http('/telegram/status', { signal, schema: telegramStatusSchema }),
    refetchOnWindowFocus: 'always',
  });
  const link = useMutation({
    mutationFn: () =>
      http('/telegram/link-token', { method: 'POST', schema: telegramLinkTokenResponseSchema }),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const unlink = useMutation({
    mutationFn: () => http('/telegram/link', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.setQueryData(queryKey, { linked: false });
      toast.success(t('disconnected'));
      return queryClient.invalidateQueries({ queryKey });
    },
  });
  const data = status.data;
  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Icon name="paperPlane" />
          </span>
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        {status.isError ? (
          <>
            <span role="alert">{t('error')}</span>
            <Button variant="outline" onClick={() => void status.refetch()}>
              {t('retry')}
            </Button>
          </>
        ) : !data ? (
          <span role="status">{t('loading')}</span>
        ) : (
          <>
            <span
              aria-live="polite"
              className="flex min-w-0 items-center gap-2 text-sm font-medium wrap-anywhere"
            >
              <span
                aria-hidden="true"
                className={
                  data.linked
                    ? 'size-2 shrink-0 rounded-full bg-emerald-500'
                    : 'size-2 shrink-0 rounded-full bg-muted-foreground'
                }
              />
              {data.linked
                ? data.username
                  ? t('named', { username: data.username })
                  : t('linked')
                : t('unlinked')}
            </span>
            <Button
              className="w-full sm:w-auto sm:shrink-0"
              variant={data.linked ? 'outline' : 'default'}
              disabled={link.isPending || unlink.isPending}
              onClick={() => (data.linked ? unlink.mutate() : link.mutate())}
            >
              {unlink.isPending
                ? t('unlinking')
                : link.isPending
                  ? t('opening')
                  : data.linked
                    ? t('unlink')
                    : t('link')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
