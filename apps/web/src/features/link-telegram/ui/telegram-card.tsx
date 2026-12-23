'use client';

import { telegramLinkTokenResponseSchema, telegramStatusSchema } from '@robots/shared';
import { Button, Card, CardHeader, CardTitle, CardDescription, CardContent } from '@robots/ui';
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });
  const data = status.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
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
            <span>
              {data.linked
                ? data.username
                  ? t('named', { username: data.username })
                  : t('linked')
                : t('unlinked')}
            </span>
            <Button
              variant={data.linked ? 'outline' : 'default'}
              disabled={link.isPending || unlink.isPending}
              onClick={() => (data.linked ? unlink.mutate() : link.mutate())}
            >
              {data.linked ? t('unlink') : t('link')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
