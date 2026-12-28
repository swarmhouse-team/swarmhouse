'use client';
import { Link } from '@/shared/i18n';
import { warehouseMapMock, type WarehouseMapBody } from '@robots/shared';
import { Button, cn, HStack, Icon, Text, VStack } from '@robots/ui';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { WarehouseMapProvider } from '@/widgets/warehouse-map';
import { isMapChanged } from '../model/edit-map';
import { EditorWorkspace } from './editor-workspace';

type SaveState = 'saved' | 'unsaved';

const saveStateDot: Record<SaveState, string> = {
  saved: 'bg-subtle-foreground',
  unsaved: 'bg-attention',
};

interface SaveStateDotProps {
  state: SaveState;
}

const SaveStateDot = (props: SaveStateDotProps) => {
  const { state } = props;
  return <span aria-hidden="true" className={cn('size-1.5 rounded-full', saveStateDot[state])} />;
};

const iconButtonClass = 'cursor-pointer disabled:pointer-events-auto disabled:cursor-not-allowed';

export interface MapEditorProps {
  roomId: string;
}

export const MapEditor = (props: MapEditorProps) => {
  const { roomId } = props;
  const t = useTranslations('mapEditor');
  const [savedMap] = useState<WarehouseMapBody>(warehouseMapMock);
  const [map, setMap] = useState<WarehouseMapBody>(warehouseMapMock);
  const saveState: SaveState = isMapChanged(savedMap, map) ? 'unsaved' : 'saved';

  return (
    <VStack
      data-room-id={roomId}
      className="app-editor h-screen min-h-[760px] bg-background font-sans text-foreground"
    >
      <HStack align="center" gap="4" className="h-14 border-b border-border px-4">
        <HStack gap="4">
          <Button asChild variant="ghost" size="icon">
            <Link href="/warehouses" aria-label={t('backToWarehouses')}>
              <Icon name="arrowLeft" strokeWidth={2} className="size-[18px]" />
            </Link>
          </Button>

          <VStack className="whitespace-nowrap">
            <Text size="sm" weight="semibold" className="whitespace-nowrap">
              {t('warehouseName')}
            </Text>
            <HStack className="gap-1.5">
              <SaveStateDot state={saveState} />
              <Text as="span" size="xs" variant="subtle" className="whitespace-nowrap">
                {t(`saveState.${saveState}`)}
              </Text>
            </HStack>
          </VStack>
        </HStack>
        <HStack max justify="end" className="gap-2">
          <HStack className="gap-1">
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('history.undo')}
              title={t('history.undoTitle')}
              disabled
              className={iconButtonClass}
            >
              <Icon name="undo" strokeWidth={2} className="size-[17px]" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('history.redo')}
              title={t('history.redoTitle')}
              disabled
              className={iconButtonClass}
            >
              <Icon name="redo" strokeWidth={2} className="size-[17px]" />
            </Button>
          </HStack>
          <Button variant="secondary" disabled>
            {t('save')}
          </Button>
        </HStack>
      </HStack>
      <WarehouseMapProvider map={map}>
        <EditorWorkspace map={map} onMapChange={setMap} />
      </WarehouseMapProvider>
    </VStack>
  );
};
