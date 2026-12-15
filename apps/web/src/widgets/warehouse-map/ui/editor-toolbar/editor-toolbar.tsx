'use client';
import { Fragment } from 'react';
import { Button, cn, HStack, Icon, type IconName, Separator } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { EditorTool } from '../../model/types';

interface EditorToolbarProps {
  value: EditorTool;
  onChange: (tool: EditorTool) => void;
  className?: string;
}

type ToolKey = 'select' | 'obstacle' | 'station' | 'robot' | 'erase';

interface ToolItem {
  value: EditorTool;
  key: ToolKey;
  hotkey: string;
  icon: IconName;
}

const toolList: ToolItem[] = [
  { value: EditorTool.SELECT, key: 'select', hotkey: 'V', icon: 'select' },
  { value: EditorTool.OBSTACLE, key: 'obstacle', hotkey: 'O', icon: 'obstacle' },
  { value: EditorTool.STATION, key: 'station', hotkey: 'S', icon: 'station' },
  { value: EditorTool.ROBOT, key: 'robot', hotkey: 'R', icon: 'robot' },
  { value: EditorTool.ERASE, key: 'erase', hotkey: 'E', icon: 'eraser' },
];

const dividerAfter: EditorTool[] = [EditorTool.SELECT, EditorTool.ROBOT];
// Технический атрибут Separator, не текст для перевода.
const VERTICAL = 'vertical' as const;

export const EditorToolbar = (props: EditorToolbarProps) => {
  const { value, onChange, className } = props;
  const t = useTranslations('mapEditor');

  return (
    <HStack
      role="toolbar"
      aria-label={t('tools.groupLabel')}
      className={cn(
        'gap-0.5 rounded-lg border border-border bg-background p-1 shadow-sm',
        className,
      )}
    >
      {toolList.map((tool) => {
        const active = tool.value === value;
        return (
          <Fragment key={tool.value}>
            <Button
              type="button"
              variant={active ? 'default' : 'ghost'}
              size="icon"
              aria-label={t(`tools.${tool.key}`)}
              aria-pressed={active}
              title={t('tools.titleWithHotkey', {
                label: t(`tools.${tool.key}`),
                hotkey: tool.hotkey,
              })}
              onClick={() => onChange(tool.value)}
            >
              <Icon name={tool.icon} strokeWidth={2} className="size-[17px]" />
            </Button>
            {dividerAfter.includes(tool.value) && (
              <Separator orientation={VERTICAL} className="mx-[3px] my-1" />
            )}
          </Fragment>
        );
      })}
    </HStack>
  );
};
