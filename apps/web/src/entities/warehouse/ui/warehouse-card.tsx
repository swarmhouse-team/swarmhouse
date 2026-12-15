import { Card, CardHeader, CardTitle, Text, cn } from '@robots/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { Link } from '@/shared/i18n';

import type { Warehouse } from '../model/warehouse';
import { SimulationStatus } from './simulation-status';
import { WarehouseRoleBadge } from './warehouse-role-badge';

type WarehouseCardProps = {
  warehouse: Warehouse;
  actions?: ReactNode;
  className?: string;
};

export function WarehouseCard({ warehouse, actions, className }: WarehouseCardProps) {
  const t = useTranslations('warehouses.card');
  const { warehouseId, name, role, mapSize, robotsCount, stationsCount, simulationStatus } =
    warehouse;

  return (
    <Card
      className={cn(
        'group relative gap-0 overflow-hidden py-0 transition-shadow hover:shadow-md',
        className,
      )}
    >
      {role === 'owner' && actions ? (
        <div className="absolute top-3 right-3 z-10">{actions}</div>
      ) : null}

      <div
        role="img"
        aria-label={t('mapPlaceholderLabel', { name })}
        className="flex aspect-video items-center justify-center border-b bg-muted/60"
      >
        <Text as="span" variant="muted" size="sm">
          {t('mapPlaceholder')}
        </Text>
      </div>

      <CardHeader className="min-w-0 gap-4 py-5">
        <div className="min-w-0 space-y-2">
          <CardTitle className="truncate pr-4 pb-1">
            <Link
              href={`/warehouses/${warehouseId}`}
              className="outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline"
            >
              {name}
            </Link>
          </CardTitle>

          <Text variant="muted" size="sm">
            {[
              t('mapSize', {
                size: mapSize ? `${mapSize.width} × ${mapSize.height}` : t('notAvailable'),
              }),
              t('robots', { count: robotsCount ?? t('notAvailable') }),
              t('stations', { count: stationsCount ?? t('notAvailable') }),
            ].join(' · ')}
          </Text>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SimulationStatus status={simulationStatus} />
          <WarehouseRoleBadge role={role} />
        </div>
      </CardHeader>
    </Card>
  );
}
