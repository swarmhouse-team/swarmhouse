'use client';
import { Button, Icon } from '@robots/ui';
import { useTranslations } from 'next-intl';
import type { MapSummary } from '../../model/map-summary';

interface EditorSummaryProps {
  summary: MapSummary;
}

export const EditorSummary = (props: EditorSummaryProps) => {
  const { summary } = props;
  const t = useTranslations('mapEditor.summary');

  return (
    <div className="absolute bottom-4 left-4 flex flex-wrap items-center gap-3.5 rounded-[10px] border border-[#E4E4E7] bg-white px-3 py-2 text-xs text-[#3F3F46]">
      <span className="font-semibold text-[#09090B]">
        {summary.width} × {summary.height}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-[#2563EB]" />
        {t('stations', { count: summary.stations })}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="size-2.5 rounded-full bg-[#EA580C]" />
        {t('robots', { count: summary.robots })}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-[#3F3F46]" />
        {t('obstacles', { count: summary.obstacles })}
      </span>
    </div>
  );
};

interface EditorZoomProps {
  /** Текущий масштаб: 1 = 100%. */
  zoom: number;
  canZoomOut: boolean;
  canZoomIn: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onZoomFit: () => void;
}

/** Плавающий контрол зума справа внизу холста. */
export const EditorZoom = (props: EditorZoomProps) => {
  const { zoom, canZoomOut, canZoomIn, onZoomOut, onZoomIn, onZoomFit } = props;
  const t = useTranslations('mapEditor.zoom');

  return (
    <div
      role="group"
      aria-label={t('groupLabel')}
      className="absolute right-4 bottom-4 flex items-center rounded-[10px] border border-[#E4E4E7] bg-white p-1"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('zoomOut')}
        disabled={!canZoomOut}
        onClick={onZoomOut}
        className="rounded-md text-[#09090B] hover:bg-[#F4F4F5]"
      >
        <Icon name="minus" strokeWidth={2} />
      </Button>
      <span aria-live="polite" className="min-w-12 text-center text-xs font-medium">
        {Math.round(zoom * 100)}%
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('zoomIn')}
        disabled={!canZoomIn}
        onClick={onZoomIn}
        className="rounded-md text-[#09090B] hover:bg-[#F4F4F5]"
      >
        <Icon name="plus" strokeWidth={2} />
      </Button>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-[#E4E4E7]" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('fit')}
        onClick={onZoomFit}
        className="rounded-md text-[#09090B] hover:bg-[#F4F4F5]"
      >
        <Icon name="maximize" strokeWidth={2} />
      </Button>
    </div>
  );
};
