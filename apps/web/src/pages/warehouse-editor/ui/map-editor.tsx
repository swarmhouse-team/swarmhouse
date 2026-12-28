'use client';
import { Link } from '@/shared/i18n';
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
import { useWarehouses } from '@/entities/warehouse';
import { http, HttpError, useErrorMessage } from '@/shared/api';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getWarehouseMapResponseSchema, type WarehouseMapBody } from '@robots/shared';
import { listTasks, saveTasks } from '../api/tasks';
import { editor, describePlan, changes, type Field, type PlanTask } from '../model/editor';
import { MapViewport } from './map-viewport';
import { TasksTab } from './tasks-tab';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { EditorTabType, isEditorTabType } from '../model/types';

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

const tabLabelKeys = {
  [EditorTabType.TASKS]: 'panel.tabs.tasks',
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
  const [activeTab, setActiveTab] = useState<EditorTabType>(EditorTabType.ADD);
  const warehouses = useWarehouses();
  const warehouse = warehouses.data?.items.find((w) => w.warehouseId === roomId);
  const map = useQuery({
    queryKey: ['warehouse-map', roomId],
    queryFn: ({ signal }) =>
      http('/warehouses/' + encodeURIComponent(roomId) + '/map', {
        signal,
        schema: getWarehouseMapResponseSchema,
      }),
    gcTime: 0,
  });
  const tasks = useQuery({
    queryKey: ['warehouse-tasks', roomId],
    queryFn: ({ signal }) => listTasks(roomId, signal),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const error = map.isError || warehouses.isError || tasks.isError;
  const ready = !!map.data && !!tasks.data;
  const status = error ? 'error' : ready ? 'ready' : 'loading';
  const initial: WarehouseMapBody = map.data ?? {
    mapId: '',
    warehouseId: roomId,
    width: 20,
    height: 20,
    version: 0,
    stations: [],
    robots: [],
    obstacles: [],
  };
  return (
    <editor.Provider
      key={roomId + (ready ? initial.mapId : '')}
      initial={ready ? initial : { ...initial, mapId: '' }}
      tasks={tasks.data ?? []}
    >
      <Editor
        roomId={roomId}
        owner={warehouse?.myRole === 'owner'}
        name={warehouse?.name}
        status={status}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />
    </editor.Provider>
  );
};
function Editor({
  roomId,
  owner,
  name,
  status,
  activeTab,
  setActiveTab,
}: {
  roomId: string;
  owner: boolean;
  name: string | undefined;
  status: 'loading' | 'error' | 'ready';
  activeTab: EditorTabType;
  setActiveTab: (tab: EditorTabType) => void;
}) {
  const t = useTranslations('mapEditor');

  const { draft, saved, past, future, change, checkpoint, undo, redo } = editor.useStore((s) => s);
  const delta = changes(draft, saved);
  const errorMessage = useErrorMessage();
  const saveState = delta.dirty ? 'unsaved' : 'saved';
  const [selected, select] = useState<PlanTask | null>(null);
  const [picking, pick] = useState<Field | null>(null);
  const [values, update] = useState({ fromStationId: '', toStationId: '' });
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => saveTasks(roomId, saved, delta, checkpoint),
  });
  const editable = owner && status === 'ready' && !save.isPending;
  const rows = useMemo(() => describePlan(draft), [draft]);
  const tasks = activeTab === EditorTabType.TASKS;

  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        pick(null);
      }
      if (
        !editable ||
        !(e.ctrlKey || e.metaKey) ||
        e.code !== 'KeyZ' ||
        e.target instanceof HTMLInputElement
      )
        return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [editable, undo, redo]);

  const handleTabChange = (value: string) => {
    if (isEditorTabType(value)) {
      pick(null);
      setActiveTab(value);
    }
  };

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
              {name ?? t('warehouseName')}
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
              disabled={!editable || !past.length}
              onClick={undo}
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
              disabled={!editable || !future.length}
              onClick={redo}
              className={iconButtonClass}
            >
              <Icon name="redo" strokeWidth={2} className="size-[17px]" />
            </Button>
          </HStack>

          <Button
            variant="secondary"
            disabled={!editable || !delta.dirty}
            onClick={() => save.mutate()}
          >
            {t('save')}
          </Button>
        </HStack>
      </HStack>
      <HStack align="stretch" className="min-h-0 flex-1">
        {status !== 'ready' ? (
          <p className="flex-1 p-4">
            {t(status === 'error' ? 'tasks.loadError' : 'tasks.loading')}
          </p>
        ) : (
          <MapViewport
            map={draft}
            row={tasks ? rows.find((r) => r.task === selected) : undefined}
            pick={
              editable && picking
                ? (s) => {
                    update({ ...values, [picking]: s.id });
                    pick(null);
                  }
                : undefined
            }
          />
        )}

        <aside
          aria-label={t('panel.label')}
          className="flex min-h-[520px] w-[380px] flex-none flex-col border-l border-border bg-background"
        >
          <Tabs
            value={activeTab}
            onValueChange={handleTabChange}
            className="min-h-0 flex-1 flex-col gap-0"
          >
            <TabsList aria-label={t('panel.label')} variant="line" className="flex-none px-3">
              {tabValues.map((value) => (
                <TabsTrigger className="px-2 text-xs" key={value} value={value}>
                  {t(tabLabelKeys[value])}
                </TabsTrigger>
              ))}
            </TabsList>

            {save.isError && (
              <p role="alert" className="p-3 text-red-600">
                {save.error instanceof HttpError ? errorMessage(save.error) : t('tasks.saveError')}
              </p>
            )}
            <TabsContent value={EditorTabType.TASKS} className="flex min-h-0 flex-col">
              {status === 'loading' ? (
                <p role="status" className="p-3">
                  {t('tasks.queueLoading')}
                </p>
              ) : status === 'error' ? (
                <p role="alert" className="p-3">
                  {t('tasks.queueLoadError')}
                </p>
              ) : (
                <TasksTab
                  stations={draft.stations}
                  rows={rows}
                  selected={selected}
                  select={select}
                  change={editable ? change : undefined}
                  values={values}
                  update={update}
                  picking={picking}
                  pick={pick}
                />
              )}
            </TabsContent>
          </Tabs>
        </aside>
      </HStack>
    </VStack>
  );
}
