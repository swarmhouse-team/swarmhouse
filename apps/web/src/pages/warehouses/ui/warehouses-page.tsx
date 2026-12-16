'use client';

import {
  toWarehouse,
  useCreateWarehouse,
  useDeleteWarehouse,
  useRenameWarehouse,
  useWarehouses,
  type Warehouse,
  type WarehouseMember,
  type WarehouseRole,
} from '@/entities/warehouse';
import { currentUserQueryKey, getCurrentUser } from '@/entities/session';
import { CreateWarehouseDialog } from '@/features/warehouse-create';
import { DeleteWarehouseDialog } from '@/features/warehouse-delete';
import { WarehouseSettingsDialog } from '@/features/warehouse-settings';
import { useRouter } from '@/shared/i18n';
import { SiteHeader } from '@/widgets/site-header';
import { WarehouseList, type WarehouseFilter } from '@/widgets/warehouse-list';
import { Button, Heading, Skeleton, Text } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse } from '@robots/shared';
import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

const skeletonCards = ['first', 'second', 'third'];

const noMembers: readonly WarehouseMember[] = [];

/** Участники склада пока берутся только из текущего пользователя: API участников ещё нет. */
function toCurrentUserMembers(
  user: MeResponse | undefined,
  role: WarehouseRole,
): readonly WarehouseMember[] {
  if (!user) {
    return noMembers;
  }

  return [
    {
      id: user.id,
      name: user.name || user.email,
      email: user.email,
      role,
      status: 'active',
      isCurrentUser: true,
    },
  ];
}

export function WarehousesPage() {
  const t = useTranslations('warehouses.page');
  const router = useRouter();
  const { data, isPending, isError, isFetching, refetch } = useWarehouses();
  const { data: currentUser } = useQuery({
    queryKey: currentUserQueryKey,
    queryFn: ({ signal }) => getCurrentUser(signal),
  });
  const { mutateAsync: createWarehouse } = useCreateWarehouse();
  const { mutateAsync: renameWarehouse } = useRenameWarehouse();
  const { mutateAsync: deleteWarehouse, isPending: isDeleting } = useDeleteWarehouse();
  const warehouses = useMemo(() => data?.items.map(toWarehouse) ?? [], [data]);
  const filter = useSearchParams()?.get('filter');
  const activeFilter = filter === 'mine' || filter === 'available' ? filter : 'all';
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [membersByWarehouse, setMembersByWarehouse] = useState<
    Record<string, readonly WarehouseMember[]>
  >({});
  const selectedWarehouseBase =
    warehouses.find(({ warehouseId }) => warehouseId === settingsId) ?? null;
  const selectedWarehouse = selectedWarehouseBase
    ? {
        ...selectedWarehouseBase,
        members:
          membersByWarehouse[selectedWarehouseBase.warehouseId] ??
          toCurrentUserMembers(currentUser, selectedWarehouseBase.role),
      }
    : null;
  const warehouseToDelete = warehouses.find(({ warehouseId }) => warehouseId === deleteId) ?? null;

  const handleFilterChange = useCallback((nextFilter: WarehouseFilter) => {
    const url = new URL(window.location.href);
    if (nextFilter === 'all') {
      url.searchParams.delete('filter');
    } else {
      url.searchParams.set('filter', nextFilter);
    }

    window.history.replaceState(null, '', url);
  }, []);

  const handleWarehouseCreate = useCallback(
    async (name: string) => {
      const { warehouseId } = await createWarehouse({ name });
      router.push(`/warehouses/${warehouseId}`);
    },
    [createWarehouse, router],
  );

  const handleWarehouseSave = useCallback(
    async (warehouseId: string, name: string) => {
      await renameWarehouse({ id: warehouseId, body: { name } });
    },
    [renameWarehouse],
  );

  const handleWarehouseMembersChange = useCallback(
    (warehouseId: string, members: readonly WarehouseMember[]) => {
      setMembersByWarehouse((prev) => ({ ...prev, [warehouseId]: members }));
    },
    [],
  );

  const handleCreateDialogOpen = useCallback(() => setIsCreateDialogOpen(true), []);

  const handleWarehouseSettings = useCallback(
    (warehouse: Warehouse) => setSettingsId(warehouse.warehouseId),
    [],
  );

  const handleWarehouseDelete = useCallback(
    (warehouse: Warehouse) => setDeleteId(warehouse.warehouseId),
    [],
  );

  const handleSettingsDialogOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      setSettingsId(null);
    }
  }, []);

  const handleDeleteDialogOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      setDeleteId(null);
    }
  }, []);

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <main>
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Heading level={1}>{t('title')}</Heading>

              <Text variant="muted" className="mt-2">
                {t('subtitle')}
              </Text>
            </div>

            <Button type="button" size="lg" onClick={handleCreateDialogOpen} className="shrink-0">
              {t('create')}
            </Button>
          </div>

          {isPending ? (
            <div role="status" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              <Text as="span" className="sr-only">
                {t('loading')}
              </Text>
              {skeletonCards.map((card) => (
                <div key={card} aria-hidden="true" className="overflow-hidden rounded-xl border">
                  <Skeleton variant="square" className="aspect-video" />
                  <div className="space-y-3 p-5">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : isError && !data ? (
            <div className="space-y-4 rounded-xl border p-8 text-center">
              <Text role="alert">{t('loadError')}</Text>
              <Button type="button" disabled={isFetching} onClick={() => void refetch()}>
                {t('retry')}
              </Button>
            </div>
          ) : (
            <WarehouseList
              warehouses={warehouses}
              activeFilter={activeFilter}
              onFilterChange={handleFilterChange}
              onCreate={handleCreateDialogOpen}
              onSettings={handleWarehouseSettings}
              onDelete={handleWarehouseDelete}
            />
          )}
        </div>

        <CreateWarehouseDialog
          open={isCreateDialogOpen}
          onOpenChange={setIsCreateDialogOpen}
          onCreate={handleWarehouseCreate}
        />

        <WarehouseSettingsDialog
          key={selectedWarehouse?.warehouseId ?? 'warehouse-settings-closed'}
          warehouse={selectedWarehouse}
          open={selectedWarehouse !== null}
          onOpenChange={handleSettingsDialogOpenChange}
          onSave={handleWarehouseSave}
          onMembersChange={handleWarehouseMembersChange}
        />

        <DeleteWarehouseDialog
          warehouse={warehouseToDelete}
          open={warehouseToDelete !== null}
          isDeleting={isDeleting}
          onOpenChange={handleDeleteDialogOpenChange}
          onConfirm={deleteWarehouse}
        />
      </main>
    </div>
  );
}
