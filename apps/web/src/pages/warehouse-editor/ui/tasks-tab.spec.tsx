import { fireEvent, screen, waitFor } from '@testing-library/react';
import { it, expect, vi, beforeEach } from 'vitest';
import { renderWithProviders } from '@/shared/lib/test-utils';
import { MapEditor } from './map-editor';
import { describePlan } from '../model/editor';
import { HttpError } from '@/shared/api';
import type { CreateTaskRequest, ReorderTasksRequest } from '@robots/shared';

const stations = Array.from({ length: 20 }, (_, i) => ({
  id: '10000000-0000-4000-8000-' + String(i).padStart(12, '0'),
  name: 'Пункт ' + (20 - i),
  x: i,
  y: 1,
}));
const a = stations[0]!,
  b = stations[1]!;
const first = { fromStationId: a.id, toStationId: b.id },
  second = { fromStationId: b.id, toStationId: a.id };
const draft = {
  mapId: 'map',
  warehouseId: 'room',
  stations,
  width: 20,
  height: 20,
  robots: [],
  obstacles: [],
  version: 0,
};
let plan: (typeof first & { id: string })[], owner: boolean;
const put = vi.fn();
const firstId = crypto.randomUUID(),
  secondId = crypto.randomUUID(),
  createdId = crypto.randomUUID();
const remove = vi.fn();
const get = vi.fn();

const post = vi.fn();
vi.mock('@/shared/i18n/routing/navigation', () => ({ Link: 'a' }));
vi.mock('@/widgets/warehouse-map', async (original) => ({
  ...(await original<typeof import('@/widgets/warehouse-map')>()),
  WarehouseMap: ({
    map,
    onPickStation,
    route,
  }: import('@/widgets/warehouse-map').WarehouseMapProps) => (
    <>
      {map.stations.map((s) => (
        <button
          key={s.id}
          disabled={!onPickStation}
          title={s.name + ' (' + s.x + ', ' + s.y + ')'}
          onClick={() => onPickStation?.(s)}
        />
      ))}
      {!!route?.length && <svg role="img" aria-label="route" />}
    </>
  ),
}));
vi.mock('@/entities/warehouse', () => ({
  useWarehouses: () => ({
    data: { items: [{ warehouseId: 'room', myRole: owner ? 'owner' : 'observer' }] },
  }),
}));
vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  http: async (
    url: string,
    options:
      | { method: 'PUT'; body: ReorderTasksRequest }
      | { method?: 'GET' | 'POST' | 'DELETE'; body?: CreateTaskRequest },
  ) => {
    if (url === '/warehouses/room/map') return draft;
    if (options.method === 'POST' && options.body) {
      post(url, options.body);
      const { fromStationId, toStationId } = options.body;
      const task = { id: createdId, fromStationId, toStationId };
      plan.push(task);
      return task;
    }
    if (options.method === 'PUT') {
      put(url, options.body);
      plan = options.body.taskIds.map((id) => plan.find((task) => task.id === id)!);
      return { items: plan, total: plan.length };
    }
    if (options.method === 'DELETE') {
      remove(url);
      plan = plan.filter((t) => !url.endsWith('/' + t.id));
      return;
    }
    await get(url);
    const offset = Number(new URL(url, 'http://localhost').searchParams.get('offset'));
    return { items: plan.slice(offset, offset + 100), total: plan.length };
  },
}));
beforeEach(() => {
  owner = true;
  plan = [{ ...first, id: firstId }];
  remove.mockClear();
  get.mockClear();
  post.mockClear();
  put.mockClear();
});
async function open() {
  const view = renderWithProviders(<MapEditor roomId="room" />);
  await screen.findByTitle('Пункт 20 (0, 1)');
  fireEvent.click(screen.getByText('Задания'));
  return view;
}
const click = (label: string) => fireEvent.click(screen.getByLabelText(label));
it('keeps the selected tab while the queue loads', async () => {
  let finish!: () => void;
  get.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  renderWithProviders(<MapEditor roomId="room" />);
  fireEvent.click(screen.getByText('Задания'));
  expect(screen.getByText('Загрузка заданий…')).toBeInTheDocument();
  expect(screen.queryByText('Нет заданий')).toBeNull();
  finish();
  expect(await screen.findByText('Пункт 20 → Пункт 19')).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Задания' })).toHaveAttribute('aria-selected', 'true');
});

it('shows a load error instead of an empty queue', async () => {
  get.mockRejectedValueOnce(new HttpError(403, { code: 'FORBIDDEN', message: 'denied' }));
  renderWithProviders(<MapEditor roomId="room" />);
  fireEvent.click(screen.getByText('Задания'));
  await screen.findByText('Не удалось загрузить очередь заданий');
  expect(screen.queryByText('Нет заданий')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('uses the physical Z key for undo and redo on a Russian keyboard', async () => {
  await open();
  click('Удалить 1');
  fireEvent.keyDown(window, { key: 'я', code: 'KeyZ', ctrlKey: true });
  expect(screen.getByRole('listitem')).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'Я', code: 'KeyZ', metaKey: true, shiftKey: true });
  expect(screen.queryByRole('listitem')).toBeNull();
});

it('explains a denied save without suggesting a retry', async () => {
  await open();
  click('Удалить 1');
  remove.mockImplementationOnce(() => {
    throw new HttpError(403, { code: 'FORBIDDEN', message: 'denied' });
  });
  fireEvent.click(screen.getByText('Сохранить карту'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Недостаточно прав для этого действия',
  );
});

it('validates, searches 20 stations, picks on map, reorders, saves, reloads and deletes', async () => {
  const view = await open();
  const add = () => fireEvent.click(screen.getByText('Добавить задание'));
  add();
  expect(screen.getAllByText('Выберите станцию')).toHaveLength(2);
  const from = screen.getByLabelText('Откуда забрать груз');
  fireEvent.focus(from);
  expect(screen.getAllByRole('option')[1]).toHaveTextContent('Пункт 2');
  fireEvent.change(from, { target: { value: '19' } });
  fireEvent.click(screen.getByRole('option'));
  click('Выбрать на карте — Куда доставить');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.getByTitle('Пункт 20 (0, 1)')).toBeDisabled();
  click('Выбрать на карте — Куда доставить');
  fireEvent.click(screen.getByTitle('Пункт 19 (1, 1)'));
  add();
  expect(screen.getByText('Выберите другую станцию')).toBeInTheDocument();
  click('Выбрать на карте — Куда доставить');
  fireEvent.click(screen.getByTitle('Пункт 20 (0, 1)'));
  add();
  expect(screen.getByText('Есть несохранённые изменения')).toBeInTheDocument();
  click('Выше 2');
  fireEvent.click(screen.getByText('Сохранить карту'));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post).toHaveBeenCalledWith('/warehouses/room/tasks', {
    ...second,
    idempotencyKey: expect.any(String),
  });
  expect(get).toHaveBeenCalledWith('/warehouses/room/tasks?limit=100&offset=0');
  await screen.findByText('Все изменения сохранены');
  expect(put).toHaveBeenCalledWith('/warehouses/room/tasks/order', {
    taskIds: [createdId, firstId],
  });
  expect(plan).toEqual([
    { ...second, id: createdId },
    { ...first, id: firstId },
  ]);
  view.unmount();
  await open();
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Пункт 19 → Пункт 20');
  click('Удалить 1');
  expect(screen.queryByText('Пункт 19 → Пункт 20')).toBeNull();
  click('Отменить');
  expect(screen.getByText('Пункт 19 → Пункт 20')).toBeInTheDocument();
  click('Повторить');
  fireEvent.click(screen.getByText('Сохранить карту'));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/warehouses/room/tasks/' + createdId));
  expect(plan).toEqual([{ ...first, id: firstId }]);
  expect(screen.queryByText('Пункт 19 → Пункт 20')).toBeNull();
});
it('observer can preview routes without editing', async () => {
  owner = false;
  await open();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByLabelText(/Выше|Ниже|Удалить/)).toBeNull();
  fireEvent.click(screen.getByText('Пункт 20 → Пункт 19'));
  expect(screen.getByRole('img')).toBeInTheDocument();
});
it('saves reordering without recreating persisted tasks', async () => {
  plan.push({ ...second, id: secondId });
  await open();
  click('Ниже 1');
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Пункт 19 → Пункт 20');
  const save = screen.getByText('Сохранить карту');
  expect(save).toBeEnabled();
  click('Отменить');
  expect(save).toBeDisabled();
  click('Повторить');
  fireEvent.click(save);
  await screen.findByText('Все изменения сохранены');
  expect(put).toHaveBeenCalledWith('/warehouses/room/tasks/order', {
    taskIds: [secondId, firstId],
  });
  expect(screen.getByText('Сохранить карту')).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});
it('warns when a referenced station is missing', async () => {
  plan = [{ ...first, id: 'removed', fromStationId: 'missing' }];
  await open();
  expect(screen.getByText('Станция удалена — задание не попадёт в очередь')).toBeInTheDocument();
});
it('finds detours and detects unreachable routes', () => {
  const map = {
    ...draft,
    stations: [a, { ...b, x: 2 }],
    plan: [{ ...first, key: 'key' }],
    obstacles: [{ x: 1, y: 1 }],
  };
  expect(describePlan(map)[0]?.path).toHaveLength(5);
  map.obstacles = Array.from({ length: 20 }, (_, y) => ({ x: 1, y }));
  expect(describePlan(map)[0]?.path).toHaveLength(0);
});

it('retries only outstanding writes after a partial save', async () => {
  await open();
  click('Удалить 1');
  click('Выбрать на карте — Откуда забрать груз');
  fireEvent.click(screen.getByTitle('Пункт 19 (1, 1)'));
  click('Выбрать на карте — Куда доставить');
  fireEvent.click(screen.getByTitle('Пункт 20 (0, 1)'));
  fireEvent.click(screen.getByText('Добавить задание'));
  remove.mockImplementationOnce(() => {
    throw new HttpError(0, { code: 'NETWORK_ERROR', message: 'offline' });
  });
  fireEvent.click(screen.getByText('Сохранить карту'));
  await screen.findByText('Нет соединения с сервером');
  fireEvent.click(screen.getByText('Сохранить карту'));
  await screen.findByText('Все изменения сохранены');
  expect(remove).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(plan).toEqual([{ ...second, id: createdId }]);
});
it('loads every page of the task list', async () => {
  plan = Array.from({ length: 101 }, () => ({ ...first, id: crypto.randomUUID() }));
  await open();
  expect(get).toHaveBeenCalledWith('/warehouses/room/tasks?limit=100&offset=100');
  expect(screen.getAllByRole('listitem')).toHaveLength(101);
  const ids = plan.map((task) => task.id);
  [ids[99], ids[100]] = [ids[100]!, ids[99]!];
  click('Выше 101');
  fireEvent.click(screen.getByText('Сохранить карту'));
  await screen.findByText('Все изменения сохранены');
  expect(put).toHaveBeenCalledWith('/warehouses/room/tasks/order', { taskIds: ids });
});

it('retains the draft and retries only PUT after a queue conflict', async () => {
  await open();
  click('Выбрать на карте — Откуда забрать груз');
  fireEvent.click(screen.getByTitle('Пункт 19 (1, 1)'));
  click('Выбрать на карте — Куда доставить');
  fireEvent.click(screen.getByTitle('Пункт 20 (0, 1)'));
  fireEvent.click(screen.getByText('Добавить задание'));
  click('Выше 2');
  put.mockImplementationOnce(() => {
    throw new HttpError(409, { code: 'TASK_ORDER_CONFLICT', message: 'stale' });
  });
  fireEvent.click(screen.getByText('Сохранить карту'));
  await screen.findByText('Состав очереди изменился. Обновите страницу и попробуйте снова');
  expect(screen.getByText('Есть несохранённые изменения')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Пункт 19 → Пункт 20');
  fireEvent.click(screen.getByText('Сохранить карту'));
  await screen.findByText('Все изменения сохранены');
  expect(post).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledTimes(2);
});
