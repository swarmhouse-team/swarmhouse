import { CELL } from '../../lib/viewport';

/** Отступ станции внутри клетки, px. */
export const STATION_INSET = 2;

/** Радиус робота: 35% клетки. */
export const ROBOT_RADIUS = CELL * 0.35;

/** Размер подписей станций и роботов в логических пикселях. */
export const LABEL_FONT_SIZE = 10;

/** Цвета слоёв карты. Общие для интерактивного холста и превью. */
export const COLOR = {
  background: '#FFFFFF',
  border: '#E4E4E7',
  grid: '#A1A1AA',
  obstacle: '#3F3F46',
  station: '#2563EB',
  robot: '#EA580C',
  label: '#3F3F46',
  markerText: '#FFFFFF',
  selection: '#09090B',
} as const;
