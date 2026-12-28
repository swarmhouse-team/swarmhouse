import { toast } from '@robots/ui';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/shared/lib/test-utils';

import { WarehouseUsersTab } from './warehouse-users-tab';

vi.mock('@robots/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@robots/ui')>()),
  toast: { error: vi.fn() },
}));

// jsdom does not implement scrolling; Radix Select calls it when the list opens.
Element.prototype.scrollIntoView = vi.fn();

const warehouseId = '11111111-1111-4111-8111-111111111111';
const currentUserId = '44444444-4444-4444-8444-444444444444';
const orlovId = '55555555-5555-4555-8555-555555555555';
const pendingInvitationId = '66666666-6666-4666-8666-666666666666';
const newInvitationId = '77777777-7777-4777-8777-777777777777';

const currentUser = {
  id: currentUserId,
  name: 'Игорь Смирнов',
  email: 'igor@example.com',
  createdAt: null,
};

const membersResponse = {
  members: [
    { userId: currentUserId, name: 'Игорь Смирнов', email: 'igor@example.com', role: 'owner' },
    { userId: orlovId, name: 'Дмитрий Орлов', email: 'd.orlov@example.com', role: 'owner' },
  ],
  invitations: [
    {
      invitationId: pendingInvitationId,
      email: 'petr@example.com',
      role: 'observer',
      status: 'pending',
    },
  ],
};

const membersUrl = `*/api/warehouses/${warehouseId}/members`;
const invitationsUrl = `*/api/warehouses/${warehouseId}/invitations`;
const server = setupServer(
  http.get('*/api/auth/me', () => HttpResponse.json(currentUser)),
  http.get(membersUrl, () => HttpResponse.json(membersResponse)),
);

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  vi.mocked(toast.error).mockClear();
});
afterAll(() => server.close());

it('shows the invite role select with the observer role by default', async () => {
  renderTab();

  expect(screen.getByRole('combobox', { name: 'Роль для приглашения' })).toHaveTextContent(
    'Наблюдатель',
  );
  expect(screen.getByRole('button', { name: 'Пригласить' })).toBeDisabled();
  await screen.findByText('2 в доступе · 1 ожидает');
});

it('shows the counter and the footer hint', async () => {
  renderTab();

  expect(await screen.findByText('2 в доступе · 1 ожидает')).toBeInTheDocument();
  expect(screen.getByText('Изменения ролей применяются сразу')).toBeInTheDocument();
});

it('invites a new email with the selected role and sends the normalized email', async () => {
  let invitePayload: unknown = null;
  server.use(
    http.post(invitationsUrl, async ({ request }) => {
      invitePayload = await request.json();
      return HttpResponse.json(
        {
          invitationId: newInvitationId,
          email: 'new.user@example.com',
          role: 'owner',
          status: 'pending',
        },
        { status: 201 },
      );
    }),
  );
  renderTab();
  await screen.findByText('2 в доступе · 1 ожидает');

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

  await waitFor(() =>
    expect(invitePayload).toEqual({ email: 'new.user@example.com', role: 'owner' }),
  );
});

function renderTab() {
  const onDone = vi.fn();
  renderWithProviders(<WarehouseUsersTab warehouseId={warehouseId} onDone={onDone} />);

  return { onDone };
}

it('rejects a duplicate of an existing participant without sending a request', async () => {
  let inviteCalls = 0;
  server.use(
    http.post(invitationsUrl, () => {
      inviteCalls += 1;
      return HttpResponse.json({}, { status: 500 });
    }),
  );
  renderTab();
  await screen.findByText('2 в доступе · 1 ожидает');

  fireEvent.change(screen.getByPlaceholderText('name@company.com'), {
    target: { value: 'D.Orlov@example.com' },
  });
  const invite = screen.getByRole('button', { name: 'Пригласить' });
  await waitFor(() => expect(invite).toBeEnabled());
  fireEvent.click(invite);

  expect(await screen.findByText('Этот пользователь уже приглашён')).toBeInTheDocument();
  expect(inviteCalls).toBe(0);
});

it('shows the unregistered email error at the field, not as a toast', async () => {
  server.use(
    http.post(invitationsUrl, () =>
      HttpResponse.json(
        { code: 'USER_NOT_REGISTERED', message: 'User with this email is not registered' },
        { status: 422 },
      ),
    ),
  );
  renderTab();
  await screen.findByText('2 в доступе · 1 ожидает');

  fireEvent.change(screen.getByPlaceholderText('name@company.com'), {
    target: { value: 'ghost@example.com' },
  });
  const invite = screen.getByRole('button', { name: 'Пригласить' });
  await waitFor(() => expect(invite).toBeEnabled());
  fireEvent.click(invite);

  expect(
    await screen.findByText('Пользователь с таким email ещё не зарегистрирован'),
  ).toBeInTheDocument();
});

it('shows a non-field API error once as a toast', async () => {
  server.use(
    http.post(invitationsUrl, () =>
      HttpResponse.json({ code: 'INTERNAL_ERROR', message: 'boom' }, { status: 500 }),
    ),
  );
  renderTab();
  await screen.findByText('2 в доступе · 1 ожидает');

  fireEvent.change(screen.getByPlaceholderText('name@company.com'), {
    target: { value: 'fresh@example.com' },
  });
  const invite = screen.getByRole('button', { name: 'Пригласить' });
  await waitFor(() => expect(invite).toBeEnabled());
  fireEvent.click(invite);

  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  expect(toast.error).toHaveBeenCalledWith('Ошибка на сервере. Попробуйте ещё раз');
});

it('shows pending participants with the invitation role and a disabled role select', async () => {
  renderTab();

  const row = (await screen.findByText('petr@example.com', { selector: 'p' })).closest('li');
  expect(row).not.toBeNull();
  expect(
    within(row as HTMLElement).getByText('Приглашение отправлено · Наблюдатель'),
  ).toBeVisible();
  expect(within(row as HTMLElement).getByText('Ожидает')).toBeVisible();
  expect(within(row as HTMLElement).getByRole('combobox')).toBeDisabled();
});

it('shows the current user role as text without a select or remove action', async () => {
  renderTab();

  const row = (await screen.findByText('Игорь Смирнов', { exact: false })).closest('li');
  expect(row).not.toBeNull();
  expect(within(row as HTMLElement).getByText('Владелец')).toBeVisible();
  expect(within(row as HTMLElement).queryByRole('combobox')).not.toBeInTheDocument();
  expect(within(row as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
});

it('removes another active participant only after confirmation', async () => {
  let removedUserId: string | null = null;
  server.use(
    http.delete(`*/api/warehouses/${warehouseId}/members/:userId`, ({ params }) => {
      removedUserId = String(params.userId);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderTab();

  fireEvent.click(
    await screen.findByRole('button', { name: 'Удалить пользователя Дмитрий Орлов' }),
  );

  const dialog = await screen.findByRole('dialog');
  expect(removedUserId).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }));

  await waitFor(() => expect(removedUserId).toBe(orlovId));
});

it('does not remove a participant when the confirmation is cancelled', async () => {
  let deleteCalls = 0;
  server.use(
    http.delete(`*/api/warehouses/${warehouseId}/members/:userId`, () => {
      deleteCalls += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderTab();

  fireEvent.click(
    await screen.findByRole('button', { name: 'Удалить пользователя Дмитрий Орлов' }),
  );
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(deleteCalls).toBe(0);
});

it('calls onDone from the footer button', async () => {
  const { onDone } = renderTab();
  await screen.findByText('2 в доступе · 1 ожидает');

  fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

  expect(onDone).toHaveBeenCalledTimes(1);
});
