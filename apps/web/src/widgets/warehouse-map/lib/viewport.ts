/** Логический размер клетки в пикселях при масштабе 1. */
export const CELL = 32;

/** Максимальный масштаб (3×). */
export const MAX_ZOOM = 3;

/** Минимальный масштаб (25%). Не зависит от размера холста, чтобы отдалять можно было всегда. */
export const MIN_ZOOM = 0.25;

/** Множитель одного шага колеса мыши. */
export const WHEEL_STEP = 1.1;

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Клетка под клиентскими координатами указателя, включая клетки за границами карты. */
export const clientPointToCell = (
  pointer: Point,
  canvasRect: { left: number; top: number },
  position: Point,
  zoom: number,
): Point => ({
  x: Math.floor((pointer.x - canvasRect.left - position.x) / (CELL * zoom)),
  y: Math.floor((pointer.y - canvasRect.top - position.y) / (CELL * zoom)),
});

/** Ограничивает значение диапазоном [min, max]. */
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Масштаб, при котором карта целиком помещается в холст.
 * Если карта или холст нулевого размера, возвращает 1, чтобы не делить на ноль.
 */
export const fitScale = (world: Size, view: Size): number => {
  if (world.width <= 0 || world.height <= 0 || view.width <= 0 || view.height <= 0) {
    return 1;
  }
  return Math.min(view.width / world.width, view.height / world.height);
};

/** Ограничивает масштаб диапазоном [MIN_ZOOM, MAX_ZOOM]. */
export const clampZoom = (zoom: number): number => clamp(zoom, MIN_ZOOM, MAX_ZOOM);

/**
 * Новый масштаб после шага колеса. `deltaY < 0` — приближение, `deltaY > 0` — отдаление.
 * Результат ограничен через `clampZoom`.
 */
export const wheelZoom = (zoom: number, deltaY: number): number => {
  if (deltaY === 0) return zoom;
  const next = deltaY < 0 ? zoom * WHEEL_STEP : zoom / WHEEL_STEP;
  return clampZoom(next);
};

/**
 * Смещение, которое центрирует карту по одной оси.
 * Используется, когда карта меньше холста по этой оси.
 */
export const centerOffset = (worldSize: number, viewSize: number): number =>
  (viewSize - worldSize) / 2;

/**
 * Позиция карты, при которой её центр совпадает с центром холста. Ограничений границами нет,
 * поэтому холст выглядит бесконечным: карту можно отодвинуть за край, а кнопка «центрировать»
 * возвращает её в центр.
 */
export const centeredPosition = (world: Size, view: Size, zoom: number): Point => ({
  x: centerOffset(world.width * CELL * zoom, view.width),
  y: centerOffset(world.height * CELL * zoom, view.height),
});

/**
 * Ограничивает позицию карты так, чтобы её край не уходил внутрь холста.
 * Если карта по оси меньше холста, она центрируется по этой оси.
 *
 * @param position позиция начала мировых координат (0, 0) на холсте, в пикселях
 * @param world размер карты в мировых единицах (клетки умножаются на CELL и zoom)
 * @param view размер холста в пикселях
 * @param zoom текущий масштаб
 */
export const clampPosition = (position: Point, world: Size, view: Size, zoom: number): Point => {
  const scaledWidth = world.width * CELL * zoom;
  const scaledHeight = world.height * CELL * zoom;

  const axis = (value: number, scaled: number, viewSize: number) =>
    scaled <= viewSize ? centerOffset(scaled, viewSize) : clamp(value, viewSize - scaled, 0);

  return {
    x: axis(position.x, scaledWidth, view.width),
    y: axis(position.y, scaledHeight, view.height),
  };
};

/**
 * Позиция карты после изменения масштаба, при которой точка под курсором остаётся на месте.
 * Результат не ограничен границами: вызывающий код должен применить `clampPosition`.
 *
 * @param position текущая позиция карты на холсте
 * @param prevZoom масштаб до изменения
 * @param nextZoom масштаб после изменения
 * @param pointer координаты курсора на холсте
 */
export const zoomAtPoint = (
  position: Point,
  prevZoom: number,
  nextZoom: number,
  pointer: Point,
): Point => {
  const worldX = (pointer.x - position.x) / prevZoom;
  const worldY = (pointer.y - position.y) / prevZoom;
  return {
    x: pointer.x - worldX * nextZoom,
    y: pointer.y - worldY * nextZoom,
  };
};
