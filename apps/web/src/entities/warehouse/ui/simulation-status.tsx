import { Text, cn } from '@robots/ui';
import { useTranslations } from 'next-intl';

import type { SimulationStatus as SimulationStatusValue } from '../model/warehouse';

type SimulationStatusProps = {
  status?: SimulationStatusValue;
  className?: string;
};

type StatusDotProps = {
  className?: string;
};

function StatusDot({ className }: StatusDotProps) {
  return <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', className)} />;
}

const statusConfig = {
  running: {
    translationKey: 'running',
    dotClassName: 'bg-success',
  },
  paused: {
    translationKey: 'paused',
    dotClassName: 'bg-warning',
  },
  not_started: {
    translationKey: 'notStarted',
    dotClassName: 'bg-muted-foreground',
  },
} satisfies Record<
  SimulationStatusValue,
  {
    translationKey: 'running' | 'paused' | 'notStarted';
    dotClassName: string;
  }
>;

export function SimulationStatus({ status, className }: SimulationStatusProps) {
  const t = useTranslations('warehouses.statuses');
  const config = status && statusConfig[status];

  return (
    <Text
      as="span"
      variant="muted"
      size="sm"
      className={cn('inline-flex items-center gap-2', className)}
    >
      {config && <StatusDot className={config.dotClassName} />}

      {t(config ? config.translationKey : 'notAvailable')}
    </Text>
  );
}
