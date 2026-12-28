export abstract class WarehouseLifecycleLock {
  abstract withLock<T>(warehouseId: string, operation: () => Promise<T>): Promise<T>;
}
