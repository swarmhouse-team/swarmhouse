import type { Meta, StoryObj } from '@storybook/nextjs';
import { type ComponentProps, useState } from 'react';
import { expect, fn } from 'storybook/test';

import { EditorTool } from '../../model/types';
import { EditorToolbar } from './editor-toolbar';

/** Тулбар контролируемый: в истории выбранный инструмент хранится в состоянии обёртки. */
function ControlledToolbar({ value, onChange, ...props }: ComponentProps<typeof EditorToolbar>) {
  const [tool, setTool] = useState(value);
  const handleChange = (nextTool: EditorTool) => {
    onChange(nextTool);
    setTool(nextTool);
  };

  return <EditorToolbar {...props} value={tool} onChange={handleChange} />;
}

const meta = {
  title: 'Widgets/WarehouseMap/EditorToolbar',
  component: EditorToolbar,
  args: { value: EditorTool.SELECT, onChange: fn() },
  argTypes: { value: { control: 'select', options: Object.values(EditorTool) } },
  // key: смена инструмента в Controls сбрасывает состояние обёртки.
  render: (args) => <ControlledToolbar key={args.value} {...args} />,
} satisfies Meta<typeof EditorToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Select: Story = {};

export const Obstacle: Story = { args: { value: EditorTool.OBSTACLE } };

export const Erase: Story = { args: { value: EditorTool.ERASE } };

export const ChooseTool: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Станция' }));
    await expect(args.onChange).toHaveBeenCalledWith(EditorTool.STATION);
    await expect(canvas.getByRole('button', { name: 'Станция' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};
