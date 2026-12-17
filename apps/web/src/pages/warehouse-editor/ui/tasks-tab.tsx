import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button, Icon, cn } from '@robots/ui';
import { createTaskRequestSchema } from '@robots/shared';
import type { PlanTask, RouteFields, Station, Field, Row } from '../model/editor';

const source: Field = 'fromStationId',
  destination: Field = 'toStationId';
interface PickerProps {
  field: Field;
  stations: Station[];
  selected: string;
  error: string | undefined;
  picking: boolean;
  choose: (id: string) => void;
  pick: () => void;
}
function StationPicker({ field, stations, selected, error, picking, choose, pick }: PickerProps) {
  const t = useTranslations('mapEditor.tasks');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const station = stations.find((s) => s.id === selected);
  const options = stations.filter((s) =>
    s.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  function select(s: Station) {
    choose(s.id);
    setOpen(false);
    setQuery('');
  }
  return (
    <div className="relative">
      <label className="mb-1 block font-medium" htmlFor={id}>
        {t(field)}
      </label>
      <div className="flex items-center gap-2">
        <div className="relative flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-background px-2 focus-within:ring-2">
          {station && !open && (
            <span className="rounded bg-blue-600 p-1 text-xs text-white">
              {station.name.slice(0, 2)}
            </span>
          )}
          <input
            id={id}
            role="combobox"
            aria-controls={id + 'list'}
            aria-expanded={open}
            aria-autocomplete="list"
            aria-activedescendant={open && options[index] ? id + index : undefined}
            aria-invalid={!!error}
            aria-describedby={error ? id + 'error' : undefined}
            autoComplete="off"
            placeholder={t('search')}
            className="min-w-0 flex-1 outline-none"
            value={open ? query : (station?.name ?? '')}
            onFocus={() => {
              setOpen(true);
              setIndex(0);
            }}
            onClick={() => setOpen(true)}
            onBlur={() => {
              setOpen(false);
              setQuery('');
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              choose('');
              setIndex(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
                setQuery('');
              }
              if (e.key === 'Enter' && open) {
                e.preventDefault();
                const match = options[index];
                if (match) select(match);
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setOpen(true);
                const next = Math.max(
                  0,
                  Math.min(options.length - 1, open ? index + (e.key === 'ArrowDown' ? 1 : -1) : 0),
                );
                setIndex(next);
                document.getElementById(id + next)?.scrollIntoView?.({ block: 'nearest' });
              }
            }}
          />
          {station && !open && (
            <span className="text-xs">
              {station.x} · {station.y}
            </span>
          )}
          <Icon name="chevronDown" className="pointer-events-none size-4" />
          {open && (
            <ul
              role="listbox"
              id={id + 'list'}
              aria-label={t(field)}
              className="absolute inset-x-0 top-full z-20 mt-1 max-h-52 overflow-auto rounded-lg border border-border bg-background p-1 shadow-lg"
            >
              {options.map((s, i) => (
                <li
                  key={s.id}
                  role="option"
                  aria-selected={i === index}
                  id={id + i}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => select(s)}
                  className={cn(
                    'flex cursor-pointer justify-between gap-2 rounded px-2 py-2 hover:bg-blue-100 hover:text-black',
                    i === index && 'bg-blue-50 text-black',
                  )}
                >
                  <span className="truncate">{s.name}</span>
                  <span className="shrink-0">
                    {s.x} · {s.y}
                  </span>
                </li>
              ))}
              {!options.length && <li>{t('none')}</li>}
            </ul>
          )}
        </div>
        <button
          type="button"
          className="size-10 rounded-lg border border-border bg-background text-xl aria-pressed:ring-2"
          aria-label={t('pick') + ' — ' + t(field)}
          title={t('pick')}
          aria-pressed={picking}
          onClick={pick}
        >
          <svg
            aria-hidden="true"
            className="mx-auto size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <circle cx="12" cy="12" r="7" />
            <path d="M12 1v6m0 10v6M1 12h6m10 0h6" />
          </svg>
        </button>
      </div>
      {error && (
        <p role="alert" id={id + 'error'} className="mt-1 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

interface Props {
  stations: Station[];
  rows: Row[];
  selected: PlanTask | null;
  select: (task: PlanTask) => void;
  change?: (plan: PlanTask[]) => void;
  values: RouteFields;
  update: (values: RouteFields) => void;
  picking: Field | null;
  pick: (field: Field | null) => void;
}
export function TasksTab({
  stations,
  rows,
  selected,
  select,
  change,
  values,
  update,
  picking,
  pick,
}: Props) {
  const t = useTranslations('mapEditor.tasks');
  const locale = useLocale();
  const sorted = [...stations].sort((a, b) =>
    a.name.localeCompare(b.name, locale, { numeric: true }),
  );
  const [submitted, setSubmitted] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const result = createTaskRequestSchema.safeParse({
    idempotencyKey: key,
    fromStationId: stations.find((s) => s.id === values.fromStationId)?.id,
    toStationId: stations.find((s) => s.id === values.toStationId)?.id,
  });
  const plan = rows.map((r) => r.task);
  function picker(field: Field) {
    const invalid = submitted && result.error?.issues.some((i) => i.path[0] === field);
    return (
      <StationPicker
        field={field}
        selected={values[field]}
        stations={sorted}
        error={
          invalid
            ? t(
                values[field] && values.fromStationId === values.toStationId
                  ? 'different'
                  : 'required',
              )
            : undefined
        }
        picking={picking === field}
        pick={() => pick(picking === field ? null : field)}
        choose={(id) => {
          pick(null);
          update({ ...values, [field]: id });
        }}
      />
    );
  }
  function move(i: number, delta: number) {
    const next = [...plan];
    const task = next.splice(i, 1)[0];
    if (task) {
      next.splice(i + delta, 0, task);
      change?.(next);
    }
  }
  return (
    <div className="min-h-0 overflow-y-auto p-4 text-sm">
      {change && (
        <>
          <p className="mb-4">{t('hint')}</p>
          <form
            className="rounded-xl border border-border bg-neutral-500/5 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              setSubmitted(true);
              if (!result.success) return;
              change([...plan, { ...values, key }]);
              setKey(crypto.randomUUID());
              setSubmitted(false);
              pick(null);
              update({ fromStationId: '', toStationId: '' });
            }}
          >
            {picker(source)}
            <div className="my-2 flex items-center gap-2 before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              <button
                className="rounded-full border border-border bg-background px-3 py-1 text-xs"
                type="button"
                onClick={() => {
                  pick(null);
                  update({ fromStationId: values.toStationId, toStationId: values.fromStationId });
                }}
              >
                <svg
                  aria-hidden="true"
                  className="mr-1 inline size-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <path d="M7 20V4L3 8m4-4 4 4m6-4v16l4-4m-4 4-4-4" />
                </svg>{' '}
                {t('swap')}
              </button>
            </div>
            {picker(destination)}
            <Button type="submit" className="mt-3 w-full">
              <Icon name="plus" className="size-4" />
              {t('add')}
            </Button>
          </form>
        </>
      )}
      <div className="mb-3 mt-4 flex items-center justify-between">
        <h3 className="font-semibold">{t('queue')}</h3>
        <span className="text-xs">{t('count', { n: rows.length })}</span>
      </div>
      {!rows.length && <p>{t('empty')}</p>}
      <ol className="space-y-2">
        {rows.map(({ task, from, to, path }, i) => {
          const title = (from?.name ?? '—') + ' → ' + (to?.name ?? '—');
          const warning = !from || !to ? t('missing') : !path.length ? t('blocked') : null;
          return (
            <li
              key={task.key}
              className={cn(
                'flex items-center rounded-xl border border-border p-2',
                selected === task && 'border-foreground bg-neutral-500/5',
              )}
            >
              <button
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                title={title}
                aria-pressed={selected === task}
                onClick={() => select(task)}
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-neutral-500/10 text-xs">
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{title}</span>
                  <span className={cn('block text-xs', warning && 'text-amber-700')}>
                    {warning ?? t('length', { n: path.length - 1 })}
                  </span>
                </span>
              </button>
              {change && (
                <>
                  {([-1, 1] as const).map((d) => (
                    <button
                      key={d}
                      disabled={!plan[i + d]}
                      aria-label={t(d < 0 ? 'up' : 'down') + ' ' + (i + 1)}
                      className="grid size-7 place-items-center disabled:opacity-25"
                      onClick={() => move(i, d)}
                    >
                      <Icon name={d < 0 ? 'chevronUp' : 'chevronDown'} className="size-4" />
                    </button>
                  ))}
                  <button
                    aria-label={t('remove') + ' ' + (i + 1)}
                    className="size-7 text-red-600"
                    onClick={() => change(plan.filter((_, j) => i !== j))}
                  >
                    <Icon name="x" className="mx-auto size-4" />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
