import type { Meta, StoryObj } from '@storybook/react';
import { type ComponentProps, useState } from 'react';
import { expect } from 'storybook/test';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

type TabsStoryProps = Omit<ComponentProps<typeof Tabs>, 'value' | 'onValueChange'> & {
  variant?: 'default' | 'line';
  defaultValue?: string;
};

/** Tabs — контролируемый компонент: значение хранит родитель. */
function TabsExample({ variant, defaultValue = 'general', ...props }: TabsStoryProps) {
  const [value, setValue] = useState(defaultValue);

  return (
    <Tabs {...props} value={value} onValueChange={setValue}>
      <TabsList
        variant={variant}
        aria-label="Настройки склада"
        className={props.orientation === 'vertical' ? 'flex-col items-stretch' : undefined}
      >
        <TabsTrigger value="general">Общие</TabsTrigger>
        <TabsTrigger value="users">Пользователи</TabsTrigger>
        <TabsTrigger value="danger" disabled>
          Опасная зона
        </TabsTrigger>
      </TabsList>
      <TabsContent value="general" className="p-2 text-sm">
        Название, размер карты и статус симуляции.
      </TabsContent>
      <TabsContent value="users" className="p-2 text-sm">
        Участники склада и их роли.
      </TabsContent>
    </Tabs>
  );
}

const meta = {
  title: 'Tabs',
  component: TabsExample,
  subcomponents: { Tabs, TabsList, TabsTrigger, TabsContent },
  args: { className: 'flex-col' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['default', 'line'] },
    orientation: { control: 'inline-radio', options: ['horizontal', 'vertical'] },
  },
} satisfies Meta<typeof TabsExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Пользователи' }));
    await expect(canvas.getByRole('tabpanel')).toHaveTextContent('Участники склада');

    // Стрелки переключают вкладки, пропуская disabled.
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('tab', { name: 'Общие' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
};

export const Line: Story = { args: { variant: 'line' } };

/** В вертикальной ориентации вкладки переключаются стрелками вверх/вниз. */
export const Vertical: Story = {
  args: { orientation: 'vertical', className: 'flex-row items-start' },
};
