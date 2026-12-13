import type { WarehouseMapBody } from '../contracts';

/**
 * Карта 20×20 из макета `Editor-Alt`: препятствия-прямоугольники, три станции и три робота.
 * Используется для Storybook и демо-страниц. Соответствует `warehouseMapBodySchema`.
 */
export const warehouseMapMock: WarehouseMapBody = {
  mapId: '01933c2a-7b3e-7a1b-8c4d-1a2b3c4d5e70',
  warehouseId: 'f47ac10b-58cc-4372-a567-0e02b2c3d480',
  version: 1,
  width: 20,
  height: 20,
  obstacles: [
    // Ряды стеллажей 1×6 (x = 3, 6, 9, 12, y = 3..8).
    ...[3, 6, 9, 12].flatMap((x) => [3, 4, 5, 6, 7, 8].map((y) => ({ x, y }))),
    // Горизонтальная стена 10×1 (y = 11, x = 3..12).
    ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((x) => ({ x, y: 11 })),
    // Блок 3×4 (x = 15..17, y = 11..14).
    ...[15, 16, 17].flatMap((x) => [11, 12, 13, 14].map((y) => ({ x, y }))),
    // Одиночные препятствия в углу.
    { x: 18, y: 19 },
    { x: 19, y: 18 },
  ],
  robots: [
    { id: 'c232ab00-9414-41ec-b3c8-9f4e5d6c7d01', name: 'R1', x: 5, y: 10 },
    { id: 'c232ab00-9414-41ec-b3c8-9f4e5d6c7d02', name: 'R2', x: 8, y: 15 },
    { id: 'c232ab00-9414-41ec-b3c8-9f4e5d6c7d03', name: 'R3', x: 14, y: 6 },
  ],
  stations: [
    { id: 'c232ab00-9414-41ec-b3c8-9f4e5d6c7e01', name: 'Приёмка', x: 1, y: 18 },
    { id: 'c232ab00-9414-41ec-b3c8-9f4e5d6c7e02', name: 'Упаковка', x: 18, y: 1 },
    { id: 'c232ab00-9414-41ec-b3c8-9f4e5d6c7e03', name: 'Архив', x: 19, y: 19 },
  ],
};
