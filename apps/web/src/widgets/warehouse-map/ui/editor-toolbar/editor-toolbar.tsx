'use client';
import { Fragment, type FC, type SVGProps } from 'react';
import { Button, cn } from '@robots/ui';
import { useTranslations } from 'next-intl';
import { SelectIcon, ObstacleIcon, StationIcon, RobotIcon, EraserIcon } from '@/shared/icons';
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
  Icon: FC<SVGProps<SVGSVGElement>>;
}

const toolList: ToolItem[] = [
  { value: EditorTool.SELECT, key: 'select', hotkey: 'V', Icon: SelectIcon },
  { value: EditorTool.OBSTACLE, key: 'obstacle', hotkey: 'O', Icon: ObstacleIcon },
  { value: EditorTool.STATION, key: 'station', hotkey: 'S', Icon: StationIcon },
  { value: EditorTool.ROBOT, key: 'robot', hotkey: 'R', Icon: RobotIcon },
  { value: EditorTool.ERASE, key: 'erase', hotkey: 'E', Icon: EraserIcon },
];

const dividerAfter: EditorTool[] = [EditorTool.SELECT, EditorTool.ROBOT];

export const EditorToolbar = (props: EditorToolbarProps) => {
  const { value, onChange, className } = props;
  const t = useTranslations('mapEditor');

  return (
    <div
      role="toolbar"
      aria-label={t('tools.groupLabel')}
      className={cn(
        'flex items-center gap-0.5 rounded-[10px] border border-[#E4E4E7] bg-white p-1 shadow-[0_2px_8px_rgba(9,9,11,0.08)]',
        className,
      )}
    >
      {toolList.map((tool) => {
        const active = tool.value === value;
        return (
          <Fragment key={tool.value}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t(`tools.${tool.key}`)}
              aria-pressed={active}
              title={t('tools.titleWithHotkey', {
                label: t(`tools.${tool.key}`),
                hotkey: tool.hotkey,
              })}
              onClick={() => onChange(tool.value)}
              className={cn(
                'rounded-[7px] text-[#09090B] hover:bg-[#F4F4F5] hover:text-[#09090B]',
                active && 'bg-[#18181B] text-white hover:bg-[#18181B] hover:text-white',
              )}
            >
              <tool.Icon width={17} height={17} aria-hidden="true" />
            </Button>
            {dividerAfter.includes(tool.value) && (
              <span aria-hidden="true" className="mx-[3px] my-1 w-px self-stretch bg-[#E4E4E7]" />
            )}
          </Fragment>
        );
      })}
    </div>
  );
};
