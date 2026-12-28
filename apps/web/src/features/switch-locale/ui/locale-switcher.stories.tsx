import type { Meta, StoryObj } from '@storybook/nextjs';
import { expect } from 'storybook/test';

import { LocaleSwitcher } from './locale-switcher';

/** Текущий язык берётся из тулбара Storybook («Язык»). */
const meta = {
  title: 'Features/SwitchLocale/LocaleSwitcher',
  component: LocaleSwitcher,
  parameters: { nextjs: { navigation: { pathname: '/ru/warehouses' } } },
} satisfies Meta<typeof LocaleSwitcher>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Russian: Story = {
  globals: { locale: 'ru' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Русский' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};

export const English: Story = {
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'English' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  },
};
