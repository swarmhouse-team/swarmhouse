import type { WarehouseRole } from '../../../domain/enums/warehouse-role';

export interface StoredWarehouseInvitation {
  id: string;
  warehouseId: string;
  email: string;
  role: WarehouseRole;
  invitedBy: string;
  createdAt: Date;
}

export type DeleteInvitationResult = { status: 'deleted' } | { status: 'not_found' };

export interface WarehouseInvitationRepository {
  insert(invitation: StoredWarehouseInvitation): Promise<boolean>;

  findByEmail(warehouseId: string, email: string): Promise<StoredWarehouseInvitation | null>;

  findById(warehouseId: string, invitationId: string): Promise<StoredWarehouseInvitation | null>;

  listForWarehouse(warehouseId: string): Promise<StoredWarehouseInvitation[]>;

  delete(warehouseId: string, invitationId: string): Promise<DeleteInvitationResult>;
}
