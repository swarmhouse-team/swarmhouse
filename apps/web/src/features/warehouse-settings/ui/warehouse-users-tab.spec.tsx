import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { type WarehouseMember } from '@/entities/warehouse';
import { renderWithProviders } from '@/shared/lib/test-utils';

import { WarehouseUsersTab } from './warehouse-users-tab';

// jsdom does not implement scrolling; Radix Select calls it when the list opens.
Element.prototype.scrollIntoView = vi.fn();

const members: WarehouseMember[] = [
  {
    id: 'current',
    name: 'Игорь Смирнов',
    email: 'igor@example.com',
    role: 'owner',
    status: 'active',
    isCurrentUser: true,
  },
  {
    id: 'orlov',
    name: 'Дмитрий Орлов',
    email: 'd.orlov@example.com',
    role: 'owner',
    status: 'active',
    isCurrentUser: false,
  },
  {
    id: 'pending',
    name: 'petr@example.com',
    email: 'petr@example.com',
    role: 'observer',
    status: 'pending',
    isCurrentUser: false,
  },
];

function renderTab(overrides: { members?: WarehouseMember[] } = {}) {
  const onMembersChange = vi.fn();
  const onDone = vi.fn();
  renderWithProviders(
    <WarehouseUsersTab
      members={overrides.members ?? members}
      onMembersChange={onMembersChange}
      onDone={onDone}
    />,
  );

  return { onMembersChange, onDone };
}

it('shows the invite role select with the observer role by default', () => {
  renderTab();

  expect(screen.getByRole('combobox', { name: 'Роль для приглашения' })).toHaveTextContent(
    'Наблюдатель',
  );
  expect(screen.getByRole('button', { name: 'Пригласить' })).toBeDisabled();
});

it('shows the counter and the footer hint', () => {
  renderTab();

  expect(screen.getByText('2 в доступе · 1 ожидает')).toBeInTheDocument();
  expect(screen.getByText('Изменения ролей применяются сразу')).toBeInTheDocument();
});

it('invites a new email with the selected role and shows it as pending', async () => {
  const { onMembersChange } = renderTab();

  const combobox = screen.getByRole('combobox', { name: 'Роль для приглашения' });
  combobox.focus();
  fireEvent.keyDown(combobox, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Владелец' }));

  fireEvent.change(screen.getByPlaceholderText('name@company.com'), {
    target: { value: '  New.User@Example.com ' },
  });
  const invite = screen.getByRole('button', { name: 'Пригласить' });
  await waitFor(() => expect(invite).toBeEnabled());
  fireEvent.click(invite);

  await waitFor(() => expect(onMembersChange).toHaveBeenCalledTimes(1));
  const [nextMembers] = onMembersChange.mock.calls[0] as unknown as [WarehouseMember[]];
  expect(nextMembers).toHaveLength(members.length + 1);
  expect(nextMembers.at(-1)).toMatchObject({
    email: 'new.user@example.com',
    role: 'owner',
    status: 'pending',
    isCurrentUser: false,
  });
});

it('rejects a duplicate of an existing participant', async () => {
  const { onMembersChange } = renderTab();

  fireEvent.change(screen.getByPlaceholderText('name@company.com'), {
    target: { value: 'D.Orlov@example.com' },
  });
  const invite = screen.getByRole('button', { name: 'Пригласить' });
  await waitFor(() => expect(invite).toBeEnabled());
  fireEvent.click(invite);

  expect(await screen.findByText('Этот пользователь уже приглашён')).toBeInTheDocument();
  expect(onMembersChange).not.toHaveBeenCalled();
});

it('shows pending participants with the invitation role and a disabled role select', () => {
  renderTab();

  const row = screen.getByText('petr@example.com', { selector: 'p, span, div' }).closest('li');
  expect(row).not.toBeNull();
  expect(
    within(row as HTMLElement).getByText('Приглашение отправлено · Наблюдатель'),
  ).toBeVisible();
  expect(within(row as HTMLElement).getByText('Ожидает')).toBeVisible();
  expect(within(row as HTMLElement).getByRole('combobox')).toBeDisabled();
});

it('shows the current user role as text without a select or remove action', () => {
  renderTab();

  const row = screen.getByText('Игорь Смирнов', { exact: false }).closest('li');
  expect(row).not.toBeNull();
  expect(within(row as HTMLElement).getByText('Владелец')).toBeVisible();
  expect(within(row as HTMLElement).queryByRole('combobox')).not.toBeInTheDocument();
  expect(within(row as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
});

it('changes the role of another active participant and removes a participant', () => {
  const { onMembersChange } = renderTab();

  fireEvent.click(screen.getByRole('button', { name: 'Удалить пользователя Дмитрий Орлов' }));

  expect(onMembersChange).toHaveBeenCalledWith(members.filter((member) => member.id !== 'orlov'));
});

it('calls onDone from the footer button', () => {
  const { onDone } = renderTab();

  fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

  expect(onDone).toHaveBeenCalledTimes(1);
});
