'use client';
import { warehouseNameSchema, type WarehouseMapBody } from '@robots/shared';
import {
  Avatar,
  Button,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
  Icon,
  HStack,
  Input,
  Label,
  Separator,
  Text,
  VStack,
} from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useZodResolver } from '@/shared/i18n';
import { getSelectedObject, type SelectedObject } from '../../model/selection-object';
import { SelectionType, type Selection } from '../../model/types';
import { useWarehouseMapSelection } from '../../model/use-warehouse-map-selection';

export interface ObjectInfoPanelProps {
  map: WarehouseMapBody;
  onRename: (selection: Selection, name: string) => void;
  onDelete: (selection: Selection) => void;
  onClearSelection: () => void;
}

const keyBadgeClass = 'rounded border border-border px-1 text-xs text-muted-foreground';

const objectTypeKeys = {
  [SelectionType.STATION]: 'object.type.station',
  [SelectionType.ROBOT]: 'object.type.robot',
  [SelectionType.OBSTACLE]: 'object.type.obstacle',
} as const;

interface NameFormValues {
  name: string;
}

const siblingNames = (map: WarehouseMapBody, type: SelectionType, selfId: string) => {
  const objects = type === SelectionType.STATION ? map.stations : map.robots;
  return objects
    .filter((object) => object.id !== selfId)
    .map((object) => object.name.toLowerCase());
};

const makeNameSchema = (taken: string[]) =>
  z.object({
    name: warehouseNameSchema.refine((name) => !taken.includes(name.toLowerCase()), {
      message: 'mapEditor.object.nameDuplicate',
    }),
  });

interface NamedObjectFormProps {
  object: Extract<SelectedObject, { type: SelectionType.STATION | SelectionType.ROBOT }>;
  taken: string[];
  onRename: (name: string) => void;
}

const NamedObjectForm = (props: NamedObjectFormProps) => {
  const { object, taken, onRename } = props;
  const t = useTranslations('mapEditor');
  const schema = makeNameSchema(taken);
  const form = useForm<NameFormValues>({
    resolver: useZodResolver(schema),
    mode: 'onBlur',
    defaultValues: { name: object.name },
  });

  useEffect(() => {
    form.reset({ name: object.name });
  }, [form, object.id, object.name]);

  const submit = form.handleSubmit((values) => {
    if (values.name !== object.name) onRename(values.name);
  });

  return (
    <Form {...form}>
      <form onSubmit={submit} noValidate>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <Label htmlFor="object-name">{t('object.nameLabel')}</Label>
              <FormControl>
                <Input
                  {...field}
                  id="object-name"
                  onBlur={() => {
                    field.onBlur();
                    void submit();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                />
              </FormControl>
              <Text size="xs" variant="subtle">
                {t('object.saveHint')}
              </Text>
              <FormMessage />
            </FormItem>
          )}
        />
      </form>
    </Form>
  );
};

export const ObjectInfoPanel = (props: ObjectInfoPanelProps) => {
  const { map, onRename, onDelete, onClearSelection } = props;
  const t = useTranslations('mapEditor');
  const { selection } = useWarehouseMapSelection();
  const object = getSelectedObject(map, selection);

  if (!selection || !object) {
    return (
      <Text size="sm" variant="subtle">
        {t('hints.select')}
      </Text>
    );
  }

  const named = object.type !== SelectionType.OBSTACLE;

  return (
    <VStack className="gap-4">
      <HStack className="gap-3">
        <Avatar size="lg" className="rounded-md bg-info font-semibold text-white">
          {object.type === SelectionType.OBSTACLE ? '' : object.name.charAt(0)}
        </Avatar>
        <VStack className="gap-0.5">
          <Text as="span" size="xs" variant="subtle">
            {t(objectTypeKeys[object.type])}
          </Text>
          <Text as="span" size="lg" weight="semibold">
            {object.type === SelectionType.OBSTACLE ? t(objectTypeKeys[object.type]) : object.name}
          </Text>
        </VStack>
      </HStack>
      {named && (
        <NamedObjectForm
          key={selection.id}
          object={object}
          taken={siblingNames(map, selection.type, selection.id)}
          onRename={(name) => onRename(selection, name)}
        />
      )}
      <VStack className="gap-2">
        <Text size="sm" weight="semibold">
          {t('object.coords')}
        </Text>
        <HStack className="gap-2">
          <HStack className="flex-1 gap-2 rounded-md bg-muted px-3 py-2">
            <Text as="span" size="xs" variant="subtle">
              {t('object.coordX')}
            </Text>
            <Text as="span" size="sm" weight="semibold">
              {object.x}
            </Text>
          </HStack>
          <HStack className="flex-1 gap-2 rounded-md bg-muted px-3 py-2">
            <Text as="span" size="xs" variant="subtle">
              {t('object.coordY')}
            </Text>
            <Text as="span" size="sm" weight="semibold">
              {object.y}
            </Text>
          </HStack>
        </HStack>
        <Text size="xs" variant="subtle">
          {t('object.dragHint')}
        </Text>
      </VStack>
      <Separator />
      <Button
        variant="outline"
        className="self-start border-destructive/40 text-destructive hover:text-destructive"
        onClick={() => onDelete(selection)}
      >
        <Icon name="trash" strokeWidth={2} />
        {t('object.delete')}
        <kbd className={keyBadgeClass}>{t('object.keys.delete')}</kbd>
      </Button>
      <Button variant="outline" className="self-start" onClick={onClearSelection}>
        {t('object.deselect')}
        <kbd className={keyBadgeClass}>{t('object.keys.deselect')}</kbd>
      </Button>
    </VStack>
  );
};
