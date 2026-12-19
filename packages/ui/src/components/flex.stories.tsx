import type { Meta, StoryObj } from '@storybook/react';

import { Flex, HStack, VStack } from './flex';

function Box({ children }: { children: string }) {
  return <div className="rounded-md border bg-muted px-4 py-2 text-sm">{children}</div>;
}

const items = (
  <>
    <Box>Первый</Box>
    <Box>Второй</Box>
    <Box>Третий</Box>
  </>
);

const meta = {
  title: 'Flex',
  component: Flex,
  subcomponents: { HStack, VStack },
  args: { direction: 'row', gap: '4', children: items },
  argTypes: {
    direction: { control: 'inline-radio', options: ['row', 'column'] },
    justify: { control: 'inline-radio', options: ['start', 'center', 'end', 'between'] },
    align: { control: 'inline-radio', options: ['start', 'center', 'end', 'stretch'] },
    gap: { control: 'inline-radio', options: ['4', '8'] },
    wrap: { control: 'inline-radio', options: ['nowrap', 'wrap'] },
    children: { control: false },
  },
} satisfies Meta<typeof Flex>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Row: Story = {};

export const Column: Story = { args: { direction: 'column', align: 'start' } };

export const SpaceBetween: Story = { args: { justify: 'between', max: true } };

export const Horizontal: Story = {
  render: ({ children }) => <HStack gap="8">{children}</HStack>,
};

export const Vertical: Story = {
  render: ({ children }) => <VStack gap="4">{children}</VStack>,
};
