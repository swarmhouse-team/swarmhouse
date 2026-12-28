import type { WarehouseMember } from '../../../domain/entities/warehouse-member';
import type { WarehouseRole } from '../../../domain/enums/warehouse-role';

export interface StoredWarehouseMember {
  warehouseId: string;
  userId: string;
  name: string;
  email: string;
  role: WarehouseRole;
}

export type MemberMutationResult = { status: 'done' } | { status: 'not_found' };

export interface WarehouseMemberRepository {
  insert(member: WarehouseMember): Promise<void>;

  find(warehouseId: string, userId: string): Promise<WarehouseMember | null>;

  listActive(warehouseId: string): Promise<StoredWarehouseMember[]>;

  lockWarehouseForOwnerChange(warehouseId: string): Promise<void>;

  countOwners(warehouseId: string): Promise<number>;

  changeRole(
    warehouseId: string,
    userId: string,
    role: WarehouseRole,
  ): Promise<MemberMutationResult>;

  delete(warehouseId: string, userId: string): Promise<MemberMutationResult>;
}
