export interface WarehouseUserRepository {
  /** Email нормализован (trim + lower case) вызывающим кодом. */
  existsByEmail(email: string): Promise<boolean>;
}
