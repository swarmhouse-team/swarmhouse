import { http } from '@/shared/api';
import {
  createWarehouseResponseSchema,
  getWarehouseResponseSchema,
  listWarehousesResponseSchema,
  renameWarehouseResponseSchema,
  type CreateWarehouseRequest,
  type RenameWarehouseRequest,
} from '@robots/shared';

const warehousesPath = '/warehouses';

const warehousePath = (id: string) => `${warehousesPath}/${encodeURIComponent(id)}`;

export function getWarehouses(signal?: AbortSignal) {
  return http(warehousesPath, { schema: listWarehousesResponseSchema, signal });
}

export function getWarehouse(id: string, signal?: AbortSignal) {
  return http(warehousePath(id), { schema: getWarehouseResponseSchema, signal });
}

export function createWarehouse(body: CreateWarehouseRequest) {
  return http(warehousesPath, { method: 'POST', body, schema: createWarehouseResponseSchema });
}

export function renameWarehouse(id: string, body: RenameWarehouseRequest) {
  return http(warehousePath(id), { method: 'PATCH', body, schema: renameWarehouseResponseSchema });
}

export function deleteWarehouse(id: string) {
  return http<void>(warehousePath(id), { method: 'DELETE' });
}
