import { type WarehouseMember } from '../../../domain/entities/warehouse-member';
export interface WarehouseMemberRepository {
  insert(member: WarehouseMember): Promise<void>;
  find(warehouseId: string, userId: string): Promise<WarehouseMember | null>;
}
