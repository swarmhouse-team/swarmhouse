import { useState } from 'react';
import { LocalIntlProvider, UiIntlProvider } from '@/shared/i18n';
import type { PlanTask } from '../model/editor';
import { describePlan, type Field } from '../model/editor';
import { TasksTab } from './tasks-tab';

const stations = Array.from({ length: 20 }, (_, i) => ({
  id: '10000000-0000-4000-8000-' + String(i).padStart(12, '0'),
  name:
    ['Приёмка 1', 'Упаковка А', 'Выдача 1', 'Стеллаж А', 'Отгрузка', 'Сортировка'][i] ??
    'Станция ' + (i + 1),
  x: i,
  y: 1,
}));
function Example({ observer = false }) {
  const [plan, change] = useState<PlanTask[]>(
    stations
      .slice(0, 5)
      .map((s, i) => ({ key: s.id, fromStationId: s.id, toStationId: stations[i + 1]!.id })),
  );
  const [selected, select] = useState<PlanTask | null>(null);
  const [picking, pick] = useState<Field | null>(null);
  const [values, update] = useState({ fromStationId: '', toStationId: '' });
  const rows = describePlan({
    mapId: 'map',
    version: 0,
    warehouseId: 'room',
    stations,
    width: 20,
    height: 20,
    robots: [],
    obstacles: [],
    plan,
  });
  return (
    <LocalIntlProvider locale="ru" timeZone="UTC">
      <UiIntlProvider>
        <div className="app-editor w-[360px]">
          <TasksTab
            {...{ stations, rows, selected, select, picking, pick, values, update }}
            change={observer ? undefined : change}
          />
        </div>
      </UiIntlProvider>
    </LocalIntlProvider>
  );
}
const meta = { title: 'Warehouse/Tasks', component: Example };
export default meta;
export const Owner = { args: { observer: false } };
export const Observer = { args: { observer: true } };
