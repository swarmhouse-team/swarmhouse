import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ComponentProps } from 'react';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/shared/lib/test-utils';

import { WarehousesPage } from './warehouses-page';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

const warehouse = {
  warehouseId: '11111111-1111-4111-8111-111111111111',
  name: 'Центральный склад',
  createdAt: null,
  updatedAt: null,
  myRole: 'owner',
};
const newWarehouseId = '22222222-2222-4222-8222-222222222222';
const mapId = '33333333-3333-4333-8333-333333333333';
const collectionUrl = '*/api/warehouses';
const warehouseUrl = `${collectionUrl}/${warehouse.warehouseId}`;
const initialList = { items: [warehouse], total: 1 };
const currentUserUrl = '*/api/auth/me';
const currentUser = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Анна Иванова',
  email: 'anna@example.com',
  createdAt: null,
};
const membersResponse = {
  members: [
    {
      userId: currentUser.id,
      name: currentUser.name,
      email: currentUser.email,
      role: 'owner',
    },
  ],
  invitations: [],
};
const server = setupServer(
  http.get(collectionUrl, () => HttpResponse.json(initialList)),
  http.get(currentUserUrl, () => HttpResponse.json(currentUser)),
  http.get(`*/api/warehouses/${warehouse.warehouseId}/members`, () =>
    HttpResponse.json(membersResponse),
  ),
);

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock('@/shared/i18n/routing/navigation', () => ({
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
  usePathname: () => '/warehouses',
  useRouter: () => ({ push, replace: vi.fn() }),
}));

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  push.mockClear();
  window.history.replaceState(null, '', '/');
});
afterAll(() => server.close());

it('loads the list after showing skeletons and preserves filter navigation', async () => {
  server.use(
    http.get(collectionUrl, async () => {
      await delay(80);
      return HttpResponse.json(initialList);
    }),
  );
  window.history.replaceState(null, '', '/ru/warehouses?filter=mine&view=cards#list');
  const { rerender } = renderWithProviders(<WarehousesPage />);

  const loading = within(screen.getByRole('main')).getByRole('status');
  expect(loading).toHaveTextContent('Загружаем склады');
  expect(loading.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(9);
  expect(await screen.findByText(warehouse.name)).toBeInTheDocument();
  expect(loading).not.toBeInTheDocument();
  expect(screen.getByRole('banner')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Swarmhouse/ })).toHaveAttribute('href', '/');
  expect(screen.getByRole('button', { name: 'Русский' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Как это работает' })).not.toBeInTheDocument();

  expect(screen.getByRole('tab', { name: /Мои/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tab', { name: /Доступные мне/ })).toHaveTextContent('0');

  fireEvent.click(screen.getByRole('tab', { name: /Все/ }));
  expect(window.location.search).toBe('?view=cards');
  expect(window.location.hash).toBe('#list');

  rerender(<WarehousesPage />);
  expect(screen.getByRole('tab', { name: /Все/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText(warehouse.name)).toBeInTheDocument();
});

it('uses the role returned by the API to filter shared warehouses and hide owner actions', async () => {
  const sharedWarehouse = {
    ...warehouse,
    warehouseId: '44444444-4444-4444-8444-444444444444',
    name: 'Учебный склад',
    myRole: 'observer',
  };
  server.use(
    http.get(collectionUrl, () =>
      HttpResponse.json({ items: [warehouse, sharedWarehouse], total: 2 }),
    ),
  );
  const { rerender } = renderWithProviders(<WarehousesPage />);

  expect(await screen.findByText(sharedWarehouse.name)).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /Открыть меню склада/ })).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: /Открыть меню склада.*Центральный склад/ }),
  ).toBeInTheDocument();
  expect(screen.getByText('Наблюдатель')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: /Доступные мне/ }));
  rerender(<WarehousesPage />);
  expect(screen.getByText(sharedWarehouse.name)).toBeInTheDocument();
  expect(screen.queryByText(warehouse.name)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Открыть меню склада/ })).not.toBeInTheDocument();
});

it('retries a failed list request', async () => {
  server.use(
    http.get(
      collectionUrl,
      () => HttpResponse.json({ code: 'FORBIDDEN', message: 'Forbidden' }, { status: 403 }),
      { once: true },
    ),
  );
  renderWithProviders(<WarehousesPage />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить склады');
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(await screen.findByText(warehouse.name)).toBeInTheDocument();
});

it('prevents creation when the name fails contract validation', async () => {
  const create = vi.fn();
  server.use(
    http.post(collectionUrl, () => {
      create();
      return new HttpResponse(null, { status: 500 });
    }),
  );
  renderWithProviders(<WarehousesPage />);
  await screen.findByText(warehouse.name);
  fireEvent.click(screen.getByRole('button', { name: 'Создать склад' }));
  const dialog = screen.getByRole('dialog');

  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Название' }), {
    target: { value: '   ' },
  });
  const submit = within(dialog).getByRole('button', { name: 'Создать склад' });
  await waitFor(() =>
    expect(within(dialog).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true'),
  );
  expect(submit).toBeDisabled();
  expect(create).not.toHaveBeenCalled();
});

it('opens the new warehouse URL after creation', async () => {
  const create = vi.fn();
  server.use(
    http.post(collectionUrl, async ({ request }) => {
      create(await request.json());
      return HttpResponse.json(
        { warehouseId: newWarehouseId, name: 'Новый терминал', mapId, version: 0 },
        { status: 201 },
      );
    }),
  );
  renderWithProviders(<WarehousesPage />);
  await screen.findByText(warehouse.name);
  fireEvent.click(screen.getByRole('button', { name: 'Создать склад' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Название' }), {
    target: { value: 'Новый терминал' },
  });
  const submit = within(dialog).getByRole('button', { name: 'Создать склад' });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);

  await waitFor(() => expect(push).toHaveBeenCalledWith(`/warehouses/${newWarehouseId}`));
  expect(create).toHaveBeenCalledWith({ name: 'Новый терминал' });
});

it('deletes a warehouse through the API after exact confirmation and refreshes the list', async () => {
  const remove = vi.fn();
  server.use(
    http.get(collectionUrl, () =>
      HttpResponse.json(remove.mock.calls.length ? { items: [], total: 0 } : initialList),
    ),
    http.delete(warehouseUrl, () => {
      remove();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderWithProviders(<WarehousesPage />);
  const menu = await screen.findByRole('button', { name: /Открыть меню склада/ });
  fireEvent.keyDown(menu, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Удалить склад' }));
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Удалить склад' });
  expect(confirm).toBeDisabled();
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: warehouse.name } });
  fireEvent.click(confirm);

  expect(await screen.findByText('Складов пока нет')).toBeInTheDocument();
  expect(remove).toHaveBeenCalledTimes(1);
});

it('renames a warehouse and updates the server-backed list', async () => {
  let savedName = warehouse.name;
  server.use(
    http.get(collectionUrl, () =>
      HttpResponse.json({ items: [{ ...warehouse, name: savedName }], total: 1 }),
    ),
    http.patch<never, { name: string }>(warehouseUrl, async ({ request }) => {
      const { name } = await request.json();
      savedName = name;
      return HttpResponse.json({ warehouseId: warehouse.warehouseId, name });
    }),
  );
  renderWithProviders(<WarehousesPage />);
  const menu = await screen.findByRole('button', { name: /Открыть меню склада/ });
  fireEvent.keyDown(menu, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Настройки склада' }));
  const dialog = await screen.findByRole('dialog');
  const name = within(dialog).getByRole('textbox', { name: 'Название' });
  expect(name).toHaveValue(warehouse.name);
  fireEvent.change(name, { target: { value: 'Переименованный склад' } });
  const submit = within(dialog).getByRole('button', { name: 'Сохранить' });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByText('Переименованный склад')).toBeInTheDocument();
  expect(screen.queryByText(warehouse.name)).not.toBeInTheDocument();
});

it('shows the signed-in user as the only warehouse member with the warehouse role', async () => {
  renderWithProviders(<WarehousesPage />);
  const menu = await screen.findByRole('button', { name: /Открыть меню склада/ });
  fireEvent.keyDown(menu, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Настройки склада' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('tab', { name: 'Пользователи' }));

  expect(
    await within(dialog).findByText(new RegExp(`${currentUser.name}.*(вы)`)),
  ).toBeInTheDocument();
  expect(within(dialog).getByText(currentUser.email)).toBeInTheDocument();
  expect(within(dialog).getAllByText('Владелец').length).toBeGreaterThan(0);
  expect(within(dialog).queryByText('Dmitry')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('dmitry@example.com')).not.toBeInTheDocument();
});
