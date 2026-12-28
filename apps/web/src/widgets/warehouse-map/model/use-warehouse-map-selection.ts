import { warehouseMapStore } from './warehouse-map-store';

export const useWarehouseMapSelection = () => {
  const selection = warehouseMapStore.useStore((s) => s.selection);
  const select = warehouseMapStore.useStore((s) => s.select);
  const clearSelection = warehouseMapStore.useStore((s) => s.clearSelection);
  return { selection, select, clearSelection };
};
