'use client';
import { Link } from '@/shared/i18n';
import { Button, cn, HStack, Icon, Tabs, TabsList, TabsTrigger, Text, VStack } from '@robots/ui';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { EditorTabType, isEditorTabType } from '../model/types';
import {
  WarehouseMap,
  WarehouseMapProvider,
  WarehouseMapSummary,
  WarehouseMapToolbar,
  WarehouseMapZoom,
} from '@/widgets/warehouse-map';
import { validWarehouseMap } from '@robots/shared';

type SaveState = 'saved' | 'unsaved';

const saveStateDot: Record<SaveState, string> = {
  saved: 'bg-[#52525B]',
  unsaved: 'bg-[#EA580C]',
};

interface SaveStateDotProps {
  state: SaveState;
}

const SaveStateDot = (props: SaveStateDotProps) => {
  const { state } = props;
  return <span aria-hidden="true" className={cn('size-1.5 rounded-full', saveStateDot[state])} />;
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
  const [saveState] = useState<SaveState>('saved');

  const handleTabChange = (value: string) => {
    if (isEditorTabType(value)) {
      setActiveTab(value);
    }
  };

  return (
    <VStack
      data-room-id={roomId}
      className="app-editor h-screen min-h-[760px] bg-white font-sans text-[#09090B]"
    >
      <HStack align="center" gap="4" className="h-14 border-b border-[#E4E4E7] px-4">
        <HStack gap="4" className="items-center ">
          <Button asChild variant="ghost" size="icon">
            <Link href="/" aria-label={t('backToWarehouses')}>
              <Icon name="arrowLeft" strokeWidth={2} className="size-[18px]" />
            </Link>
          </Button>

          <VStack className="whitespace-nowrap">
            <Text size="sm" weight="semibold" className="whitespace-nowrap">
              {t('warehouseName')}
            </Text>
            <HStack className="items-center gap-1.5">
              <SaveStateDot state={saveState} />
              <Text as="span" size="xs" className="whitespace-nowrap text-[#52525B]">
                {t(`saveState.${saveState}`)}
              </Text>
            </HStack>
          </VStack>
        </HStack>
        <HStack max justify="end" className="items-center gap-2">
          <HStack className="items-center gap-1">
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
      <HStack className="min-h-0 flex-1">
        <WarehouseMapProvider map={validWarehouseMap}>
          <div className="relative min-h-[520px] min-w-0 flex-1">
            <WarehouseMap map={validWarehouseMap} />
            <WarehouseMapToolbar />
            <WarehouseMapSummary map={validWarehouseMap} />
            <WarehouseMapZoom />
          </div>
        </WarehouseMapProvider>
        <aside
          aria-label={t('panel.label')}
          className="flex min-h-[520px] w-[360px] flex-none flex-col border-l border-[#E4E4E7] bg-white"
        >
          <Tabs
            value={activeTab}
            onValueChange={handleTabChange}
            className="flex-none flex-col gap-0"
          >
            <TabsList
              aria-label={t('panel.label')}
              className="flex w-full flex-none gap-0 rounded-none border-b border-[#E4E4E7] bg-transparent p-0 px-3"
            >
              {tabValues.map((value) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-11 flex-1 cursor-pointer rounded-none bg-transparent px-0 text-[13px] font-normal text-[#09090B] shadow-none data-[state=active]:bg-transparent data-[state=active]:font-medium data-[state=active]:shadow-[inset_0_-2px_0_#18181B]"
                >
                  {t(tabLabelKeys[value])}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </aside>
      </HStack>
    </VStack>
  );
};
