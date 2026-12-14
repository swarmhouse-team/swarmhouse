'use client';
import { Fragment } from 'react';
import { Button, cn, HStack, Icon, type IconName } from '@robots/ui';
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

export const EditorToolbar = (props: EditorToolbarProps) => {
  const { value, onChange, className } = props;
  const t = useTranslations('mapEditor');

  return (
    <HStack
      role="toolbar"
      aria-label={t('tools.groupLabel')}
      className={cn(
        'gap-0.5 rounded-[10px] border border-[#E4E4E7] bg-white p-1 shadow-[0_2px_8px_rgba(9,9,11,0.08)]',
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
              <Icon name={tool.icon} className="size-[17px]" />
            </Button>
            {dividerAfter.includes(tool.value) && (
              <span aria-hidden="true" className="mx-[3px] my-1 w-px self-stretch bg-[#E4E4E7]" />
            )}
          </Fragment>
        );
      })}
    </HStack>
  );
};
