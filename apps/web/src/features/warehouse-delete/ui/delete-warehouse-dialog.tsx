'use client';

import type { Warehouse } from '@/entities/warehouse';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Text,
} from '@robots/ui';
import { useTranslations } from 'next-intl';
import { type ChangeEvent, type FormEvent, useCallback, useState } from 'react';

type DeleteWarehouseDialogProps = {
  warehouse: Warehouse | null;
  open: boolean;
  isDeleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (warehouseId: string) => Promise<void>;
};

export function DeleteWarehouseDialog({
  warehouse,
  open,
  isDeleting,
  onOpenChange,
  onConfirm,
}: DeleteWarehouseDialogProps) {
  const t = useTranslations('warehouses.delete');
  const [confirmation, setConfirmation] = useState('');

  const isConfirmed = warehouse !== null && confirmation === warehouse.name;

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (isDeleting) {
        return;
      }

      if (!nextOpen) {
        setConfirmation('');
      }

      onOpenChange(nextOpen);
    },
    [isDeleting, onOpenChange],
  );

  const handleConfirmationChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setConfirmation(event.target.value),
    [],
  );

  const handleCancel = useCallback(() => handleOpenChange(false), [handleOpenChange]);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (!warehouse || !isConfirmed || isDeleting) {
        return;
      }

      try {
        await onConfirm(warehouse.warehouseId);
      } catch {
        // The shared mutation cache shows the error toast.
        return;
      }

      setConfirmation('');
      onOpenChange(false);
    },
    [isConfirmed, isDeleting, onConfirm, onOpenChange, warehouse],
  );

  if (!warehouse) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="pb-0">
            <DialogTitle>{t('title')}</DialogTitle>

            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-5">
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
              <Text variant="destructive" size="sm" weight="medium">
                {t('consequencesTitle')}
              </Text>

              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted-foreground">
                <Text as="li" variant="muted" size="sm">
                  {t('consequences.map')}
                </Text>
                <Text as="li" variant="muted" size="sm">
                  {t('consequences.robotsAndStations')}
                </Text>
                <Text as="li" variant="muted" size="sm">
                  {t('consequences.settingsAndMembers')}
                </Text>
                <Text as="li" variant="muted" size="sm">
                  {t('consequences.simulationData')}
                </Text>
              </ul>
            </div>

            <div>
              <Label htmlFor="warehouse-delete-confirmation">{t('confirmationLabel')}</Label>

              <Text size="sm" weight="semibold" className="mt-1 wrap-break-word">
                {warehouse.name}
              </Text>

              <Input
                id="warehouse-delete-confirmation"
                value={confirmation}
                onChange={handleConfirmationChange}
                placeholder={warehouse.name}
                autoComplete="off"
                className="mt-3"
              />

              <Text variant="muted" size="xs" className="mt-2">
                {t('confirmationHint')}
              </Text>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleCancel} disabled={isDeleting}>
              {t('cancel')}
            </Button>

            <Button type="submit" variant="destructive" disabled={!isConfirmed || isDeleting}>
              {t('submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
