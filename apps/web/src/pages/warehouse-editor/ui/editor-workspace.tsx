'use client';
import type { WarehouseMapBody } from '@robots/shared';
import { HStack, Tabs, TabsContent, TabsList, TabsTrigger } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import {
  ObjectInfoPanel,
  useWarehouseMapSelection,
  WarehouseMap,
  WarehouseMapSummary,
  WarehouseMapToolbar,
  WarehouseMapZoom,
  type Selection,
} from '@/widgets/warehouse-map';
import { isEditableTarget } from '../model/is-editable-target';
import { removeObject, renameObject } from '../model/edit-map';
import { EditorTabType, isEditorTabType } from '../model/types';

const tabLabelKeys = {
  [EditorTabType.ADD]: 'panel.tabs.add',
  [EditorTabType.OBJECT]: 'panel.tabs.object',
  [EditorTabType.LIST]: 'panel.tabs.list',
  [EditorTabType.CHECK]: 'panel.tabs.check',
} as const;

const tabValues = Object.values(EditorTabType);

export interface EditorWorkspaceProps {
  map: WarehouseMapBody;
  onMapChange: (map: WarehouseMapBody) => void;
}

/** Холст, сводка и боковая панель. Читает выделение из стора карты, поэтому живёт внутри провайдера. */
export const EditorWorkspace = (props: EditorWorkspaceProps) => {
  const { map, onMapChange } = props;
  const t = useTranslations('mapEditor');
  const [activeTab, setActiveTab] = useState<EditorTabType>(EditorTabType.ADD);
  const { selection, clearSelection } = useWarehouseMapSelection();

  const [shownSelection, setShownSelection] = useState(selection);
  if (shownSelection !== selection) {
    setShownSelection(selection);
    if (selection) setActiveTab(EditorTabType.OBJECT);
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.key === 'Escape') {
        clearSelection();
        return;
      }
      if (event.key === 'Delete' && selection) {
        onMapChange(removeObject(map, selection));
        clearSelection();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [map, selection, onMapChange, clearSelection]);

  const handleTabChange = (value: string) => {
    if (isEditorTabType(value)) setActiveTab(value);
  };

  const handleRename = (target: Selection, name: string) => {
    onMapChange(renameObject(map, target, name));
  };

  const handleDelete = (target: Selection) => {
    onMapChange(removeObject(map, target));
    clearSelection();
  };

  return (
    <HStack align="stretch" className="min-h-0 flex-1">
      <div className="relative min-h-[520px] min-w-0 flex-1">
        <WarehouseMap map={map} />
        <WarehouseMapToolbar />
        <WarehouseMapZoom />
        <WarehouseMapSummary map={map} />
      </div>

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
          <TabsContent value={EditorTabType.OBJECT} className="p-4">
            <ObjectInfoPanel
              map={map}
              onRename={handleRename}
              onDelete={handleDelete}
              onClearSelection={clearSelection}
            />
          </TabsContent>
        </Tabs>
      </aside>
    </HStack>
  );
};
