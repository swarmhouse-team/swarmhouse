'use client';
import { Button, HStack, Icon, Text } from '@robots/ui';
import { useTranslations } from 'next-intl';
import type { MapSummary } from '../../model/map-summary';

// Технические значения атрибутов: не текст для перевода.
const SUMMARY_WRAP = 'wrap' as const;
const ZOOM_LIVE_REGION = 'polite' as const;

interface SummaryDotProps {
  className: string;
}

/** Цветной маркер типа объекта в сводке. */
const SummaryDot = (props: SummaryDotProps) => {
  const { className } = props;
  return <span aria-hidden="true" className={className} />;
};

interface EditorSummaryProps {
  summary: MapSummary;
}

export const EditorSummary = (props: EditorSummaryProps) => {
  const { summary } = props;
  const t = useTranslations('mapEditor.summary');

  return (
    <HStack
      wrap={SUMMARY_WRAP}
      className="absolute bottom-4 left-4 gap-3.5 rounded-[10px] border border-[#E4E4E7] bg-white px-3 py-2 text-[#3F3F46]"
    >
      <Text as="span" size="xs" weight="semibold">
        {summary.width} × {summary.height}
      </Text>
      <HStack className="items-center gap-1.5">
        <SummaryDot className="size-2.5 rounded-[2px] bg-[#2563EB]" />
        <Text as="span" size="xs">
          {t('stations', { count: summary.stations })}
        </Text>
      </HStack>
      <HStack className="items-center gap-1.5">
        <SummaryDot className="size-2.5 rounded-full bg-[#EA580C]" />
        <Text as="span" size="xs">
          {t('robots', { count: summary.robots })}
        </Text>
      </HStack>
      <HStack className="items-center gap-1.5">
        <SummaryDot className="size-2.5 rounded-[2px] bg-[#3F3F46]" />
        <Text as="span" size="xs">
          {t('obstacles', { count: summary.obstacles })}
        </Text>
      </HStack>
    </HStack>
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
    <HStack
      role="group"
      aria-label={t('groupLabel')}
      className="absolute right-4 bottom-4 items-center rounded-[10px] border border-[#E4E4E7] bg-white p-1"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('zoomOut')}
        disabled={!canZoomOut}
        onClick={onZoomOut}
      >
        <Icon name="minus" strokeWidth={2} />
      </Button>

      <Text
        as="span"
        size="xs"
        weight="medium"
        aria-live={ZOOM_LIVE_REGION}
        className="min-w-12 text-center"
      >
        {Math.round(zoom * 100)}%
      </Text>

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('zoomIn')}
        disabled={!canZoomIn}
        onClick={onZoomIn}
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
      >
        <Icon name="maximize" strokeWidth={2} />
      </Button>
    </HStack>
  );
};
