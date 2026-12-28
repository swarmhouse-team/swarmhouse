import { describe, expect, it } from 'vitest';

import {
  centerOffset,
  clientPointToCell,
  centeredPosition,
  clampPosition,
  clampZoom,
  fitScale,
  MAX_ZOOM,
  MIN_ZOOM,
  wheelZoom,
  WHEEL_STEP,
  zoomAtPoint,
  CELL,
} from './viewport';

describe('clientPointToCell', () => {
  const rect = { left: 110, top: 45 };
  const position = { x: -20, y: 30 };

  it.each([MIN_ZOOM, 1, 1.375, MAX_ZOOM])(
    'учитывает положение холста и сдвиг при масштабе %s',
    (zoom) => {
      const size = CELL * zoom;
      const boundary = { x: 90 + 3 * size, y: 75 + 5 * size };
      expect(clientPointToCell(boundary, rect, position, zoom)).toEqual({ x: 3, y: 5 });
      expect(
        clientPointToCell({ x: boundary.x - 0.1, y: boundary.y - 0.1 }, rect, position, zoom),
      ).toEqual({ x: 2, y: 4 });
    },
  );

  it('сохраняет отрицательные координаты сразу за началом сетки', () => {
    expect(clientPointToCell({ x: 89.9, y: 74.9 }, rect, position, 1)).toEqual({ x: -1, y: -1 });
  });
});

describe('fitScale', () => {
  it('возвращает масштаб, при котором карта помещается целиком по более тесной оси', () => {
    // 20 клеток × 32px = 640px, холст 320×640 → по ширине 0.5, по высоте 1
    expect(fitScale({ width: 640, height: 640 }, { width: 320, height: 640 })).toBe(0.5);
  });

  it('возвращает 1 для пустого размера, чтобы не делить на ноль', () => {
    expect(fitScale({ width: 0, height: 640 }, { width: 320, height: 640 })).toBe(1);
    expect(fitScale({ width: 640, height: 640 }, { width: 0, height: 0 })).toBe(1);
  });
});

describe('clampZoom', () => {
  it('не опускает масштаб ниже MIN_ZOOM', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
  });

  it('не поднимает масштаб выше MAX_ZOOM', () => {
    expect(clampZoom(10)).toBe(MAX_ZOOM);
  });

  it('оставляет значение внутри диапазона без изменений', () => {
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it('допускает масштаб ниже fitScale и ниже 100%', () => {
    expect(clampZoom(0.5)).toBe(0.5);
    expect(clampZoom(1.2)).toBe(1.2);
  });
});

describe('wheelZoom', () => {
  it('приближает при отрицательном deltaY и отдаляет при положительном', () => {
    expect(wheelZoom(1, -100)).toBeCloseTo(WHEEL_STEP);
    expect(wheelZoom(1, 100)).toBeCloseTo(1 / WHEEL_STEP);
  });

  it('не меняет масштаб при deltaY = 0', () => {
    expect(wheelZoom(1, 0)).toBe(1);
  });

  it('не выходит за пределы диапазона', () => {
    expect(wheelZoom(MAX_ZOOM, -100)).toBe(MAX_ZOOM);
    expect(wheelZoom(MIN_ZOOM, 100)).toBe(MIN_ZOOM);
  });
});

describe('centerOffset', () => {
  it('центрирует по оси, когда карта меньше холста', () => {
    expect(centerOffset(200, 500)).toBe(150);
  });

  it('возвращает отрицательное смещение, когда карта больше холста', () => {
    expect(centerOffset(600, 500)).toBe(-50);
  });
});

describe('centeredPosition', () => {
  it('центрирует карту меньше холста по обеим осям', () => {
    // 10×10 клеток при zoom = 1 = 320×320 px, холст 500×400
    expect(centeredPosition({ width: 10, height: 10 }, { width: 500, height: 400 }, 1)).toEqual({
      x: 90,
      y: 40,
    });
  });

  it('возвращает отрицательную позицию для карты больше холста, без ограничения', () => {
    // 40×40 клеток при zoom = 1 = 1280×1280 px, холст 500×400
    expect(centeredPosition({ width: 40, height: 40 }, { width: 500, height: 400 }, 1)).toEqual({
      x: (500 - 1280) / 2,
      y: (400 - 1280) / 2,
    });
  });

  it('учитывает масштаб', () => {
    // 10×10 клеток при zoom = 2 = 640×640 px, холст 800×800
    expect(centeredPosition({ width: 10, height: 10 }, { width: 800, height: 800 }, 2)).toEqual({
      x: 80,
      y: 80,
    });
  });
});

describe('clampPosition', () => {
  const view = { width: 500, height: 400 };
  // при zoom = 1 карта 10×10 клеток = 320×320 px: меньше холста по ширине и высоте
  const small = { width: 10, height: 10 };
  // 40×40 клеток = 1280×1280 px: больше холста
  const large = { width: 40, height: 40 };

  it('центрирует маленькую карту по обеим осям', () => {
    const result = clampPosition({ x: 999, y: -999 }, small, view, 1);

    expect(result.x).toBe(centerOffset(10 * CELL, view.width));
    expect(result.y).toBe(centerOffset(10 * CELL, view.height));
  });

  it('не даёт большой карте уйти левее и правее холста', () => {
    const scaledWidth = 40 * CELL;
    expect(clampPosition({ x: 100, y: 0 }, large, view, 1).x).toBe(0);
    expect(clampPosition({ x: -10000, y: 0 }, large, view, 1).x).toBe(view.width - scaledWidth);
  });

  it('не даёт большой карте уйти выше и ниже холста', () => {
    const scaledHeight = 40 * CELL;
    expect(clampPosition({ x: 0, y: 100 }, large, view, 1).y).toBe(0);
    expect(clampPosition({ x: 0, y: -10000 }, large, view, 1).y).toBe(view.height - scaledHeight);
  });

  it('оставляет позицию без изменений, если она внутри допустимых границ', () => {
    expect(clampPosition({ x: -100, y: -100 }, large, view, 1)).toEqual({ x: -100, y: -100 });
  });
});

describe('zoomAtPoint', () => {
  it('сохраняет мировую точку под курсором при изменении масштаба', () => {
    const position = { x: -40, y: -20 };
    const pointer = { x: 200, y: 150 };

    const next = zoomAtPoint(position, 1, 2, pointer);

    // мировая точка под курсором до зума
    const worldBefore = { x: (pointer.x - position.x) / 1, y: (pointer.y - position.y) / 1 };
    // после зума она должна оставаться под тем же курсором
    expect(next.x + worldBefore.x * 2).toBeCloseTo(pointer.x);
    expect(next.y + worldBefore.y * 2).toBeCloseTo(pointer.y);
  });

  it('не меняет позицию, если масштаб не меняется', () => {
    const position = { x: 12, y: 34 };
    expect(zoomAtPoint(position, 1.5, 1.5, { x: 100, y: 100 })).toEqual(position);
  });
});
