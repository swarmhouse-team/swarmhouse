/** How long a warehouse details entry may stay stale. */
export const WAREHOUSE_DETAILS_TTL_MS = 30_000;

/** `warehouseId` is the lowercase id already stored for the warehouse. */
export function warehouseDetailsCacheKey(warehouseId: string): string {
  return `warehouse:details:v1:${warehouseId}`;
}
