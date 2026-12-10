'use client';
import { Button, cn, HStack, Icon, Separator, Text } from '@robots/ui';
import { useTranslations } from 'next-intl';
import type { MapSummary } from '../../model/map-summary';

// Технические значения атрибутов: не текст для перевода.
const SUMMARY_WRAP = 'wrap' as const;
const ZOOM_LIVE_REGION = 'polite' as const;
const SUMMARY_DOT_KIND = {
  station: 'station',
  robot: 'robot',
  obstacle: 'obstacle',
} as const;
const VERTICAL = 'vertical' as const;

type SummaryDotKind = (typeof SUMMARY_DOT_KIND)[keyof typeof SUMMARY_DOT_KIND];

/** Готовые пресеты маркеров сводки: форма и цвет заданы внутри, снаружи не передаются. */
const summaryDotClasses: Record<SummaryDotKind, string> = {
  station: 'rounded-[2px] bg-info',
  robot: 'rounded-full bg-attention',
  obstacle: 'rounded-[2px] bg-subtle-foreground',
};

interface SummaryDotProps {
  kind: SummaryDotKind;
}

/** Цветной маркер типа объекта в сводке. */
const SummaryDot = (props: SummaryDotProps) => {
  const { kind } = props;
  return <span aria-hidden="true" className={cn('size-2.5', summaryDotClasses[kind])} />;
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
      className="absolute bottom-4 left-4 gap-3.5 rounded-lg border border-border bg-background px-3 py-2"
    >
      <Text as="span" size="xs" weight="semibold" variant="subtle">
        {summary.width} × {summary.height}
      </Text>
      <HStack className="gap-1.5">
        <SummaryDot kind={SUMMARY_DOT_KIND.station} />
        <Text as="span" size="xs" variant="subtle">
          {t('stations', { count: summary.stations })}
        </Text>
      </HStack>
      <HStack className="gap-1.5">
        <SummaryDot kind={SUMMARY_DOT_KIND.robot} />
        <Text as="span" size="xs" variant="subtle">
          {t('robots', { count: summary.robots })}
        </Text>
      </HStack>
      <HStack className="gap-1.5">
        <SummaryDot kind={SUMMARY_DOT_KIND.obstacle} />
        <Text as="span" size="xs" variant="subtle">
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
      className="absolute right-4 bottom-4 rounded-lg border border-border bg-background p-1"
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
      <Separator orientation={VERTICAL} className="mx-1 h-5 self-center" />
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
