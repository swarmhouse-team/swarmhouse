'use client';
import { Link } from '@/shared/i18n';
import { warehouseMapMock } from '@robots/shared';
import {
  Button,
  cn,
  HStack,
  Icon,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
  VStack,
} from '@robots/ui';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  WarehouseMap,
  WarehouseMapProvider,
  AddObjectsPanel,
  WarehouseMapSummary,
  WarehouseMapToolbar,
  WarehouseMapZoom,
  warehouseMapStore,
} from '@/widgets/warehouse-map';
import { EditorTabType, isEditorTabType } from '../model/types';

type SaveState = 'saved' | 'unsaved';

const saveStateDot: Record<SaveState, string> = {
  saved: 'bg-subtle-foreground',
  unsaved: 'bg-attention',
};

const SaveStatus = () => {
  const t = useTranslations('mapEditor.saveState');
  const state = warehouseMapStore.useStore((s) => (s.isDirty ? 'unsaved' : 'saved'));
  return (
    <HStack className="gap-1.5">
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', saveStateDot[state])} />
      <Text as="span" size="xs" variant="subtle" className="whitespace-nowrap">
        {t(state)}
      </Text>
    </HStack>
  );
};

const EditorMap = () => {
  const map = warehouseMapStore.useStore((s) => s.map);
  return (
    <div className="relative min-h-[520px] min-w-0 flex-1">
      <WarehouseMap map={map} />
      <WarehouseMapToolbar />
      <WarehouseMapZoom />
      <WarehouseMapSummary map={map} />
    </div>
  );
};

const iconButtonClass = 'cursor-pointer disabled:pointer-events-auto disabled:cursor-not-allowed';

const tabLabelKeys = {
  [EditorTabType.ADD]: 'panel.tabs.add',
  [EditorTabType.OBJECT]: 'panel.tabs.object',
  [EditorTabType.LIST]: 'panel.tabs.list',
  [EditorTabType.CHECK]: 'panel.tabs.check',
} as const;

const tabValues = Object.values(EditorTabType);

export interface MapEditorProps {
  /** Идентификатор из адреса `/warehouses/[roomId]`. */
  roomId: string;
}

export const MapEditor = (props: MapEditorProps) => {
  const { roomId } = props;
  const t = useTranslations('mapEditor');
  const [activeTab, setActiveTab] = useState<EditorTabType>(EditorTabType.ADD);

  const handleTabChange = (value: string) => {
    if (isEditorTabType(value)) {
      setActiveTab(value);
    }
  };

  return (
    <WarehouseMapProvider key={roomId} map={warehouseMapMock}>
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
              <SaveStatus />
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
        <HStack align="stretch" className="min-h-0 flex-1">
          <EditorMap />

          <aside
            aria-label={t('panel.label')}
            className="flex min-h-[520px] w-[360px] flex-none flex-col border-l border-border bg-background"
          >
            <Tabs
              value={activeTab}
              onValueChange={handleTabChange}
              className="flex-none flex-col gap-0"
            >
              <TabsList aria-label={t('panel.label')} variant="line" className="flex-none px-3">
                {tabValues.map((value) => (
                  <TabsTrigger key={value} value={value}>
                    {t(tabLabelKeys[value])}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value={EditorTabType.ADD}>
                <AddObjectsPanel />
              </TabsContent>
            </Tabs>
          </aside>
        </HStack>
      </VStack>
    </WarehouseMapProvider>
  );
};
