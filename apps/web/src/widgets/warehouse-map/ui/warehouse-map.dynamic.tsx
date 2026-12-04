'use client';
import dynamic from 'next/dynamic';

/**
 * Интерактивная карта склада без SSR: Konva работает с `window` и `canvas`.
 * Пока модуль грузится, показывается пустая область того же размера, что и карта в редакторе.
 */
export const WarehouseMap = dynamic(
  () => import('./warehouse-map').then((module) => module.WarehouseMap),
  {
    ssr: false,
    loading: () => <div className="absolute inset-0 bg-[#F4F4F5]" />,
  },
);

/**
 * Превью карты склада без SSR. Размер задаёт родитель через `className`.
 * Пока модуль грузится, показывается пустой блок того же размера.
 */
export const WarehouseMapPreview = dynamic(
  () => import('./warehouse-map-preview').then((module) => module.WarehouseMapPreview),
  {
    ssr: false,
    loading: () => <div className="h-full w-full bg-[#F4F4F5]" />,
  },
);
