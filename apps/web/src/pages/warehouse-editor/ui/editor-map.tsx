import { cn } from '@robots/ui';
import { useTranslations } from 'next-intl';
import type { Draft, Row, Station } from '../model/editor';
interface Props {
  map: Draft;
  row: Row | undefined;
  pick: ((s: Station) => void) | undefined;
}
export function EditorMap({ map, row, pick }: Props) {
  const t = useTranslations('mapEditor');
  const { width, height, stations, obstacles, robots } = map;
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center justify-center overflow-auto bg-neutral-500/5 p-4">
      {pick && (
        <p role="status" className="mb-3">
          {t('tasks.picking')}
        </p>
      )}
      <div
        className="relative grid aspect-square w-full max-w-[min(85vh,900px)] border border-border bg-background"
        style={{
          gridTemplateColumns: 'repeat(' + width + ',1fr)',
          gridTemplateRows: 'repeat(' + height + ',1fr)',
        }}
      >
        {Array.from({ length: width * height }, (_, i) => {
          const x = i % width,
            y = Math.floor(i / width);
          const here = (p: { x: number; y: number }) => p.x === x && p.y === y;
          const station = stations.find(here),
            wall = obstacles.some(here);
          const robot = robots.find(here);
          const active = station && (station === row?.from || station === row?.to);
          const name =
            station?.name ?? (robot ? t('tools.robot') : wall ? t('tools.obstacle') : '');
          return (
            <button
              type="button"
              key={i}
              title={name + ' (' + x + ', ' + y + ')'}
              aria-label={name + ' ' + x + ' · ' + y}
              disabled={!pick || !station}
              onClick={() => station && pick?.(station)}
              className={cn(
                'relative grid min-h-0 min-w-0 place-items-center border-b border-r border-border text-xs enabled:cursor-pointer enabled:hover:bg-blue-200',
                wall && 'bg-neutral-500',
                station && 'z-10 rounded bg-blue-600 text-white enabled:hover:bg-blue-800',
                station && pick && 'ring-2 ring-blue-400',
                active && 'ring-2 ring-orange-500',
                robot && 'rounded-full bg-emerald-600 text-white',
              )}
            >
              {robot ? 'R' : station?.name.split(' ').at(-1)?.slice(0, 2)}
            </button>
          );
        })}
        {row && row.path.length > 0 && (
          <svg
            aria-label={row.from?.name + ' → ' + row.to?.name}
            role="img"
            className="pointer-events-none absolute inset-0 size-full"
            viewBox={'0 0 ' + width + ' ' + height}
          >
            <polyline
              points={row.path.map((p) => p.x + 0.5 + ',' + (p.y + 0.5)).join(' ')}
              fill="none"
              stroke="#f97316"
              strokeWidth=".15"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
}
