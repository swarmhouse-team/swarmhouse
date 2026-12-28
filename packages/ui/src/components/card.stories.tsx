import type { Meta, StoryObj } from '@storybook/react';

import { Button } from './button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card';

const meta = {
  title: 'Card',
  component: Card,
  subcomponents: { CardHeader, CardTitle, CardDescription, CardContent, CardFooter },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Центральный склад</CardTitle>
        <CardDescription>Карта 20 × 12 · 3 робота · 3 станции</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm">Симуляция запущена, все роботы на маршрутах.</p>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Button variant="outline">Отмена</Button>
        <Button>Открыть</Button>
      </CardFooter>
    </Card>
  ),
};

export const HeaderOnly: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle>Только заголовок</CardTitle>
        <CardDescription>Карточка без контента и футера</CardDescription>
      </CardHeader>
    </Card>
  ),
};

export const TitleAsHeading: Story = {
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardTitle asChild>
          <h2>Заголовок h2 через asChild</h2>
        </CardTitle>
      </CardHeader>
    </Card>
  ),
};
