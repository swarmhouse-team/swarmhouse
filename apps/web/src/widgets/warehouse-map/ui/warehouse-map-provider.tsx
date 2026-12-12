'use client';
import type { WarehouseMapBody } from '@robots/shared';
import type { ReactNode } from 'react';
import { warehouseMapStore } from '../model/warehouse-map-store';

export interface WarehouseMapProviderProps {
  map: WarehouseMapBody;
  children: ReactNode;
}

/**
 * Стор редактора карты для холста, тулбара, сводки и зума.
 * Не импортирует Konva, поэтому безопасен для SSR и может стоять в статическом импорте.
 */
export const WarehouseMapProvider = (props: WarehouseMapProviderProps) => {
  const { map, children } = props;

  return (
    <warehouseMapStore.Provider width={map.width} height={map.height}>
      {children}
    </warehouseMapStore.Provider>
  );
};
